package com.suvai.notification;
import com.suvai.common.error.ApiException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import java.time.Instant;
import java.util.*;
/**
 * In-app notification centre. Other services POST to /internal on events
 * (order status changes etc.) with failure-tolerant callers, so a
 * notification outage never breaks ordering. Push/email/SMS fan-out via
 * Kafka is the production design (documented, not run locally).
 */
@Service
public class NotificationService {
    public record NotificationView(Long id,String type,String title,String body,String orderId,
                                   boolean read,Instant createdAt) {}
    public record CreateRequest(Long userId,String type,String title,String body,String orderId) {}
    private final NotificationRepository repo;
    public NotificationService(NotificationRepository repo){this.repo=repo;}

    @Transactional
    public NotificationView create(CreateRequest req){
        if(req.userId()==null||req.title()==null||req.title().isBlank()
            ||req.body()==null||req.body().isBlank())
            throw ApiException.validation("userId, title and body are required",Map.of());
        Notification n=new Notification(req.userId(),
            req.type()==null||req.type().isBlank()?"INFO":req.type().toUpperCase(Locale.ROOT),
            req.title().trim(),req.body().trim(),req.orderId());
        return view(repo.save(n));
    }
    @Transactional
    public List<NotificationView> list(Long userId){
        if(!repo.existsByUserId(userId)){ // one-time welcome so the centre is never empty
            repo.save(new Notification(userId,"WELCOME","Welcome to Suvai! \uD83C\uDF89",
                "Order updates, offers and account alerts will appear here.",null));
        }
        return repo.findByUserIdOrderByCreatedAtDesc(userId).stream().map(this::view).toList();
    }
    @Transactional(readOnly=true)
    public long unreadCount(Long userId){ return repo.countByUserIdAndReadFalse(userId); }
    @Transactional
    public NotificationView markRead(Long userId,Long id){
        Notification n=repo.findById(id).orElseThrow(()->ApiException.notFound("Notification",id));
        if(!n.userId.equals(userId)) throw ApiException.forbidden("This notification belongs to another user");
        n.read=true; return view(repo.save(n));
    }
    @Transactional
    public int markAllRead(Long userId){ return repo.markAllRead(userId); }
    NotificationView view(Notification n){ return new NotificationView(n.id,n.type,n.title,n.body,
        n.orderId,n.read,n.createdAt); }
}
