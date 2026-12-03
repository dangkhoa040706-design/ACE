package com.ace.hotel;

import com.ace.hotel.dto.OnlineBookingRequestDto;
import com.ace.hotel.dto.WalkInCheckInDto;
import com.ace.hotel.exception.BusinessException;
import com.ace.hotel.repository.UserRepository;
import com.ace.hotel.service.*;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.jdbc.Sql;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.annotation.Propagation;
import java.time.LocalDate;
import java.util.concurrent.*;
import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest(properties={"logging.level.root=WARN", "debug=false"})
@Transactional
@Sql("/sample-data.sql")
class RoomHoldFlowTest {
    @Autowired RoomHoldService holds;
    @Autowired BookingService bookings;
    @Autowired CheckInService checkin;
    @Autowired UserRepository users;
    private OnlineBookingRequestDto request() {
        var r=new OnlineBookingRequestDto();
        r.setRoomTypeId(1L);r.setRoomId(1L);r.setRoomNumber("101");
        r.setCheckInDate(LocalDate.now());r.setCheckOutDate(LocalDate.now().plusDays(1));r.setGuestCount(2);
        return r;
    }
    private WalkInCheckInDto walkin() {
        var r=new WalkInCheckInDto();r.setRoomId(1L);r.setGuestCount(1);
        r.setFullName("Test Walkin");r.setPhone("0909999999");r.setCheckOutDate(LocalDate.now().plusDays(1));return r;
    }
    @Test void paymentConvertsHoldAndDuplicateCannotCreateAnotherBooking() {
        var r=request();var hold=holds.acquire(3,1,r.getCheckInDate(),r.getCheckOutDate(),2,"{}",3,null);
        r.setHoldToken(hold.token());var guest=users.findByUsername("khach").orElseThrow();
        var b=bookings.createOnlineBookingWithDeposit(r,guest);
        assertEquals(1L,b.getRoom().getRoomId());assertNull(holds.current(3));
        assertThrows(BusinessException.class,()->bookings.createOnlineBookingWithDeposit(r,guest));
    }
    @Test void walkinBlockedByHoldAndAlsoByConfirmedReservation() {
        var r=request();var hold=holds.acquire(3,1,r.getCheckInDate(),r.getCheckOutDate(),2,"{}",2,null);
        var staff=users.findByUsername("nhanvien").orElseThrow();
        assertThrows(BusinessException.class,()->checkin.processWalkInCheckIn(walkin(),staff));
    }
    @Test void confirmedOnlineRoomCannotBeUsedForWalkinDespiteSpareTypeQuota() {
        var r=request();var hold=holds.acquire(3,1,r.getCheckInDate(),r.getCheckOutDate(),2,"{}",3,null);
        r.setHoldToken(hold.token());bookings.createOnlineBookingWithDeposit(r,users.findByUsername("khach").orElseThrow());
        assertThrows(BusinessException.class,()->checkin.processWalkInCheckIn(walkin(),users.findByUsername("nhanvien").orElseThrow()));
    }
    @Test void changingDatesAtPaymentWithoutNewHoldIsRejected() {
        var r=request();var hold=holds.acquire(3,1,r.getCheckInDate(),r.getCheckOutDate(),2,"{}",3,null);
        r.setHoldToken(hold.token());r.setCheckOutDate(r.getCheckOutDate().plusDays(1));
        assertThrows(BusinessException.class,()->bookings.createOnlineBookingWithDeposit(r,users.findByUsername("khach").orElseThrow()));
    }
    @Test
    @Transactional(propagation=Propagation.NOT_SUPPORTED)
    void onlineHoldAndWalkinAtSameTimeOnlyOneWins() throws Exception {
        var staff=users.findByUsername("nhanvien").orElseThrow();
        var gate=new CountDownLatch(1);
        try(var executor=Executors.newFixedThreadPool(2)) {
            var online=executor.submit(()->{gate.await();try{holds.acquire(3,1,LocalDate.now(),LocalDate.now().plusDays(1),2,"{}",2,null);return true;}catch(BusinessException ex){return false;}});
            var desk=executor.submit(()->{gate.await();try{checkin.processWalkInCheckIn(walkin(),staff);return true;}catch(BusinessException ex){return false;}});
            gate.countDown();
            assertNotEquals(online.get(10,TimeUnit.SECONDS),desk.get(10,TimeUnit.SECONDS));
        }
    }
}
