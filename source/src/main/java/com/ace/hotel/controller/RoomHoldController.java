package com.ace.hotel.controller;

import com.ace.hotel.exception.BusinessException;
import com.ace.hotel.service.RoomHoldService;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import java.time.LocalDate;
import java.util.Map;

@RestController
public class RoomHoldController {
    private final RoomHoldService holds;
    private final ObjectMapper mapper;
    public RoomHoldController(RoomHoldService holds, ObjectMapper mapper) { this.holds=holds; this.mapper=mapper; }
    public record HoldRequest(long roomId, LocalDate checkIn, LocalDate checkOut, int guests, Map<String,String> draft, int step, String token) {}
    private String draft(HoldRequest request) throws Exception {
        String json=mapper.writeValueAsString(request.draft() == null ? Map.of() : request.draft());
        if (json.length()>15000) throw new BusinessException("Thông tin đặt phòng quá dài.");
        return json;
    }
    @GetMapping("/customer/room-hold")
    public Map<String,Object> current(Authentication auth) {
        var hold=holds.current(holds.userId(auth.getName()));
        return Map.of("hold",hold==null ? Map.of() : hold,"serverNow",System.currentTimeMillis());
    }
    @PostMapping("/customer/room-hold")
    public Map<String,Object> acquire(@RequestBody HoldRequest req, Authentication auth) throws Exception {
        var hold=holds.acquire(holds.userId(auth.getName()),req.roomId(),req.checkIn(),req.checkOut(),req.guests(),draft(req),req.step(),req.token());
        return Map.of("hold",hold,"serverNow",System.currentTimeMillis());
    }
    @PostMapping("/customer/room-hold/draft")
    public Map<String,Boolean> save(@RequestBody HoldRequest req, Authentication auth) throws Exception {
        holds.saveDraft(holds.userId(auth.getName()),req.token(),draft(req),req.step());
        return Map.of("ok",true);
    }
    @PostMapping("/customer/room-hold/release")
    public Map<String,Boolean> release(@RequestBody HoldRequest req, Authentication auth) {
        holds.release(holds.userId(auth.getName()),req.token());
        return Map.of("ok",true);
    }
    @GetMapping("/staff/room-holds")
    public Map<String,Object> staff() { return Map.of("holds",holds.activeForStaff(),"serverNow",System.currentTimeMillis()); }
    @ExceptionHandler(BusinessException.class)
    public ResponseEntity<?> conflict(BusinessException ex) { return ResponseEntity.status(409).body(Map.of("error",ex.getMessage())); }
}
