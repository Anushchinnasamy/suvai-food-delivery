package com.suvai.notification;
import com.suvai.common.error.ApiException;
import org.junit.jupiter.api.Test;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
class NotificationServiceTest {
    private NotificationRepository repoWithStore(List<Notification> store){
        NotificationRepository repo=mock(NotificationRepository.class);
        when(repo.save(any())).thenAnswer(i->{Notification n=i.getArgument(0);
            if(n.id==null)n.id=(long)(store.size()+1); if(!store.contains(n))store.add(n); return n;});
        when(repo.findByUserIdOrderByCreatedAtDesc(anyLong())).thenAnswer(i->store.stream()
            .filter(n->n.userId.equals(i.getArgument(0))).toList());
        when(repo.existsByUserId(anyLong())).thenAnswer(i->store.stream()
            .anyMatch(n->n.userId.equals(i.getArgument(0))));
        when(repo.findById(anyLong())).thenAnswer(i->store.stream()
            .filter(n->n.id.equals(i.getArgument(0))).findFirst());
        when(repo.countByUserIdAndReadFalse(anyLong())).thenAnswer(i->store.stream()
            .filter(n->n.userId.equals(i.getArgument(0))&&!n.read).count());
        when(repo.markAllRead(anyLong())).thenAnswer(i->{int c=0;
            for(Notification n:store) if(n.userId.equals(i.getArgument(0))&&!n.read){n.read=true;c++;} return c;});
        return repo;
    }
    @Test void createListAndWelcomeSeed(){
        List<Notification> store=new ArrayList<>();
        var svc=new NotificationService(repoWithStore(store));
        var seeded=svc.list(7L); // empty -> welcome notification
        assertEquals(1,seeded.size()); assertEquals("WELCOME",seeded.get(0).type());
        var created=svc.create(new NotificationService.CreateRequest(7L,"ORDER","Order placed","On its way","SUV1"));
        assertFalse(created.read()); assertEquals("SUV1",created.orderId());
        assertEquals(2,svc.list(7L).size()); // no second welcome
        assertThrows(ApiException.class,()->svc.create(
            new NotificationService.CreateRequest(null,"ORDER","t","b",null)));
    }
    @Test void markReadAndUnreadCount(){
        List<Notification> store=new ArrayList<>();
        var svc=new NotificationService(repoWithStore(store));
        svc.create(new NotificationService.CreateRequest(7L,"ORDER","A","a","SUV1"));
        var b=svc.create(new NotificationService.CreateRequest(7L,"ORDER","B","b","SUV1"));
        assertEquals(2,svc.unreadCount(7L));
        assertTrue(svc.markRead(7L,b.id()).read());
        assertEquals(1,svc.unreadCount(7L));
        assertThrows(ApiException.class,()->svc.markRead(99L,b.id())); // other user
        assertEquals(1,svc.markAllRead(7L));
        assertEquals(0,svc.unreadCount(7L));
    }
}
