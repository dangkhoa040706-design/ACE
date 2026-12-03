package com.ace.hotel.service;

import com.ace.hotel.dto.OnlineBookingRequestDto;
import com.ace.hotel.exception.BusinessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.util.*;

/** Durable single-room holds. All inventory writers share the database mutex.
 * The lock is held only during a short transaction, never for the ten-minute hold. */
@Service
public class RoomHoldService {
    private final JdbcTemplate jdbc;
    public RoomHoldService(JdbcTemplate jdbc) { this.jdbc = jdbc; }

    public void lockInventory() {
        jdbc.queryForObject("SELECT id FROM booking_inventory_lock WHERE id=1 FOR UPDATE", Integer.class);
    }

    public long userId(String username) {
        return jdbc.queryForObject("SELECT user_id FROM users WHERE username=?", Long.class, username);
    }

    public record Hold(String token, long roomId, String roomNumber, long roomTypeId, String roomTypeName,
                       String checkIn, String checkOut, long expiresAt, String draft, int step) {}

    public Hold current(long userId) {
        var rows = jdbc.query("""
            SELECT h.*, r.room_number, r.room_type_id, t.name FROM room_holds h
            JOIN rooms r ON r.room_id=h.room_id JOIN room_types t ON t.room_type_id=r.room_type_id
            WHERE h.user_id=? AND h.expires_at>?
            """, (rs, n) -> new Hold(rs.getString("token"), rs.getLong("room_id"), rs.getString("room_number"),
                rs.getLong("room_type_id"), rs.getString("name"), rs.getString("check_in_date"),
                rs.getString("check_out_date"), rs.getTimestamp("expires_at").toInstant().toEpochMilli(),
                rs.getString("draft_json"), rs.getInt("step")), userId, Timestamp.from(Instant.now()));
        return rows.isEmpty() ? null : rows.get(0);
    }

    public Set<Long> heldRooms(long typeId, LocalDate in, LocalDate out, long excludedUser) {
        return new HashSet<>(jdbc.queryForList("""
            SELECT h.room_id FROM room_holds h JOIN rooms r ON r.room_id=h.room_id
            WHERE r.room_type_id=? AND h.user_id<>? AND h.expires_at>?
            AND h.check_in_date<? AND h.check_out_date>?
            """, Long.class, typeId, excludedUser, Timestamp.from(Instant.now()), out, in));
    }

    public void assertRoomFree(long roomId, LocalDate in, LocalDate out, long excludedUser, long excludedBooking) {
        Integer bookings = jdbc.queryForObject("""
            SELECT COUNT(*) FROM bookings WHERE room_id=? AND booking_id<>?
            AND status IN ('RESERVED','CHECKED_IN') AND check_in_date<? AND check_out_date>?
            """, Integer.class, roomId, excludedBooking, out, in);
        if (bookings != null && bookings > 0)
            throw new BusinessException("Phòng vừa được đặt trong khoảng ngày này. Vui lòng chọn phòng khác.");
        Integer holds = jdbc.queryForObject("""
            SELECT COUNT(*) FROM room_holds WHERE room_id=? AND user_id<>? AND expires_at>?
            AND check_in_date<? AND check_out_date>?
            """, Integer.class, roomId, excludedUser, Timestamp.from(Instant.now()), out, in);
        if (holds != null && holds > 0)
            throw new BusinessException("Phòng đang được khách online giữ trong khoảng ngày này. Vui lòng chọn phòng khác hoặc chờ hết hạn giữ.");
    }

    @Transactional
    public Hold acquire(long userId, long roomId, LocalDate in, LocalDate out, int guests, String draft, int step, String expectedToken) {
        lockInventory();
        if (in == null || out == null || in.isBefore(LocalDate.now()) || !out.isAfter(in))
            throw new BusinessException("Vui lòng chọn ngày lưu trú hợp lệ.");
        var rooms = jdbc.queryForList("""
            SELECT r.status, t.capacity FROM rooms r JOIN room_types t ON t.room_type_id=r.room_type_id WHERE r.room_id=?
            """, roomId);
        if (rooms.isEmpty()) throw new BusinessException("Không tìm thấy phòng.");
        var room = rooms.get(0);
        if ("MAINTENANCE".equals(room.get("STATUS")) || (in.equals(LocalDate.now()) && !"AVAILABLE".equals(room.get("STATUS"))))
            throw new BusinessException("Phòng chưa sẵn sàng đón khách. Vui lòng chọn phòng khác.");
        if (guests < 1 || guests > ((Number) room.get("CAPACITY")).intValue())
            throw new BusinessException("Số khách vượt quá sức chứa của phòng.");
        Hold old = current(userId);
        if (old != null && !Objects.equals(old.token(), expectedToken))
            throw new BusinessException("Bạn có lượt giữ đang hoạt động. Hãy tiếp tục lượt giữ hoặc hủy trước khi chọn lại.");
        assertRoomFree(roomId, in, out, userId, -1);
        Integer remaining = jdbc.queryForObject("""
            SELECT (SELECT COUNT(*) FROM rooms r2 WHERE r2.room_type_id=r.room_type_id AND r2.status<>'MAINTENANCE')
            - (SELECT COUNT(*) FROM bookings b WHERE b.room_type_id=r.room_type_id AND b.status IN ('RESERVED','CHECKED_IN')
              AND b.check_in_date<? AND b.check_out_date>?)
            - (SELECT COUNT(*) FROM room_holds h JOIN rooms r3 ON r3.room_id=h.room_id
              WHERE r3.room_type_id=r.room_type_id AND h.user_id<>? AND h.expires_at>? AND h.check_in_date<? AND h.check_out_date>?)
            FROM rooms r WHERE r.room_id=?
            """, Integer.class, out,in,userId,Timestamp.from(Instant.now()),out,in,roomId);
        if (remaining == null || remaining < 1) throw new BusinessException("Hạng phòng vừa hết chỗ. Vui lòng chọn phòng khác.");
        boolean same = old != null && old.roomId() == roomId && old.checkIn().equals(in.toString()) && old.checkOut().equals(out.toString());
        String token = same ? old.token() : UUID.randomUUID().toString();
        Instant expiry = same ? Instant.ofEpochMilli(old.expiresAt()) : Instant.now().plusSeconds(600);
        jdbc.update("DELETE FROM room_holds WHERE user_id=?", userId);
        jdbc.update("INSERT INTO room_holds(user_id,token,room_id,check_in_date,check_out_date,expires_at,draft_json,step) VALUES(?,?,?,?,?,?,?,?)",
            userId, token, roomId, in, out, Timestamp.from(expiry), draft, Math.max(1, Math.min(3, step)));
        return current(userId);
    }

    @Transactional
    public void saveDraft(long userId, String token, String draft, int step) {
        lockInventory();
        jdbc.update("UPDATE room_holds SET draft_json=?,step=? WHERE user_id=? AND token=? AND expires_at>?",
            draft, Math.max(1, Math.min(3, step)), userId, token, Timestamp.from(Instant.now()));
    }

    @Transactional
    public void release(long userId, String token) {
        lockInventory();
        jdbc.update("DELETE FROM room_holds WHERE user_id=? AND token=?", userId, token);
    }

    public void validateForPayment(long userId, OnlineBookingRequestDto request) {
        Hold hold = current(userId);
        if (hold == null || !Objects.equals(hold.token(), request.getHoldToken()))
            throw new BusinessException("Lượt giữ phòng đã hết hạn hoặc đã thay đổi. Vui lòng kiểm tra và giữ phòng lại trước khi xác nhận cọc.");
        if (!hold.checkIn().equals(request.getCheckInDate().toString()) || !hold.checkOut().equals(request.getCheckOutDate().toString())
            || !Objects.equals(hold.roomTypeId(), request.getRoomTypeId())
            || (request.getRoomId() != null ? hold.roomId() != request.getRoomId() : !hold.roomNumber().equals(request.getRoomNumber())))
            throw new BusinessException("Thông tin phòng không khớp lượt giữ. Vui lòng chọn lại phòng.");
        request.setRoomId(hold.roomId());
    }

    public void protectRoomChange(long roomId) {
        lockInventory();
        Integer count=jdbc.queryForObject("SELECT COUNT(*) FROM room_holds WHERE room_id=? AND expires_at>?",Integer.class,roomId,Timestamp.from(Instant.now()));
        if(count != null && count>0) throw new BusinessException("Phòng đang được khách online giữ. Vui lòng chờ lượt giữ kết thúc trước khi thay đổi phòng.");
        jdbc.update("DELETE FROM room_holds WHERE room_id=? AND expires_at<=?",roomId,Timestamp.from(Instant.now()));
    }

    public List<Map<String,Object>> activeForStaff() {
        return jdbc.query("""
            SELECT h.*,r.room_number FROM room_holds h JOIN rooms r ON r.room_id=h.room_id
            WHERE h.expires_at>? ORDER BY r.room_number
            """, (rs,n) -> Map.<String,Object>of("roomId",rs.getLong("room_id"), "roomNumber",rs.getString("room_number"),
                "checkIn",rs.getString("check_in_date"), "checkOut",rs.getString("check_out_date"),
                "expiresAt",rs.getTimestamp("expires_at").toInstant().toEpochMilli()), Timestamp.from(Instant.now()));
    }
}
