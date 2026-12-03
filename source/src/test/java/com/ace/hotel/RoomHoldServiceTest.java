package com.ace.hotel;

import com.ace.hotel.service.RoomHoldService;
import com.ace.hotel.dto.OnlineBookingRequestDto;
import com.ace.hotel.exception.BusinessException;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.jdbc.JdbcTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.jdbc.Sql;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import java.time.LocalDate;
import java.util.concurrent.*;
import static org.junit.jupiter.api.Assertions.*;

@JdbcTest
@Import(RoomHoldService.class)
@Transactional(propagation = Propagation.NOT_SUPPORTED)
@Sql(scripts = {"/schema.sql", "/sample-data.sql"})
class RoomHoldServiceTest {
    @Autowired RoomHoldService holds;
    @Autowired JdbcTemplate jdbc;
    private final LocalDate in = LocalDate.now().plusDays(30);
    private final LocalDate out = in.plusDays(1);
    private RoomHoldService.Hold acquire(long user, long room, String token) {
        return holds.acquire(user,room,in,out,2,"{\"fullName\":\"Test\"}",2,token);
    }
    @Test void reopeningSameRoomKeepsDeadlineAndDraft() {
        var first=acquire(3,1,null);
        var second=acquire(3,1,first.token());
        assertEquals(first.expiresAt(),second.expiresAt());
        assertEquals(first.token(),second.token());
        assertEquals(first.expiresAt(),holds.current(3).expiresAt());
        holds.saveDraft(3,first.token(),"{\"fullName\":\"Restored\"}",3);
        assertEquals(3,holds.current(3).step());
        assertTrue(holds.current(3).draft().contains("Restored"));
    }
    @Test void switchingReleasesOldRoomAndInvalidatesOldToken() {
        var first=acquire(3,1,null);
        var second=acquire(3,6,first.token());
        assertNotEquals(first.token(),second.token());
        assertEquals(6,holds.current(3).roomId());
        assertTrue(second.expiresAt()>=first.expiresAt());
        assertDoesNotThrow(()->acquire(1,1,null));
        holds.release(3,first.token());
        assertNotNull(holds.current(3));
        assertThrows(BusinessException.class,()->acquire(3,1,first.token()));
    }
    @Test void failedSwitchPreservesOldHold() {
        var first=acquire(3,1,null);
        acquire(1,6,null);
        assertThrows(BusinessException.class,()->acquire(3,6,first.token()));
        assertEquals(first,holds.current(3));
        assertThrows(BusinessException.class,()->holds.assertRoomFree(1,in,out,-1,-1));
        assertDoesNotThrow(()->holds.assertRoomFree(1,out,out.plusDays(1),-1,-1));
    }
    @Test void expiredHoldsDoNotBlockAndCannotPay() {
        var first=acquire(3,1,null);
        jdbc.update("UPDATE room_holds SET expires_at=DATEADD('SECOND',-1,CURRENT_TIMESTAMP) WHERE user_id=3");
        assertNull(holds.current(3));
        assertTrue(holds.heldRooms(1,in,out,-1).isEmpty());
        var request=new OnlineBookingRequestDto();request.setHoldToken(first.token());
        request.setCheckInDate(in);request.setCheckOutDate(out);request.setRoomTypeId(1L);request.setRoomId(1L);
        assertThrows(BusinessException.class,()->holds.validateForPayment(3,request));
        assertDoesNotThrow(()->acquire(1,1,null));
    }
    @Test void bookedRoomCannotBeHeldEvenWhenTypeHasOtherRooms() {
        assertThrows(BusinessException.class,()->holds.acquire(3,4,LocalDate.now(),LocalDate.now().plusDays(1),2,"{}",2,null));
    }
    @Test void concurrentRequestsForSameRoomOnlyOneWins() throws Exception {
        var gate=new CountDownLatch(1);
        try(var executor=Executors.newFixedThreadPool(2)) {
            Callable<Boolean> one=()->{gate.await();try{acquire(3,1,null);return true;}catch(BusinessException ex){return false;}};
            Callable<Boolean> two=()->{gate.await();try{acquire(1,1,null);return true;}catch(BusinessException ex){return false;}};
            var a=executor.submit(one);var b=executor.submit(two);gate.countDown();
            assertNotEquals(a.get(10,TimeUnit.SECONDS),b.get(10,TimeUnit.SECONDS));
        }
        assertEquals(1,jdbc.queryForObject("SELECT COUNT(*) FROM room_holds WHERE room_id=1",Integer.class));
    }
}
