package com.suvai.profile;
import com.suvai.common.error.ApiException;
import org.junit.jupiter.api.Test;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
class ProfileServiceTest {
    private final Map<Long,ProfileAccount> accountStore=new HashMap<>();
    private final List<WalletTransaction> txStore=new ArrayList<>();
    private final List<Address> addressStore=new ArrayList<>();
    private final List<Favourite> favStore=new ArrayList<>();
    private final List<SavedPaymentMethod> payStore=new ArrayList<>();
    private ProfileService svc(){
        ProfileAccountRepository accounts=mock(ProfileAccountRepository.class);
        when(accounts.findById(anyLong())).thenAnswer(i->Optional.ofNullable(accountStore.get(i.getArgument(0))));
        when(accounts.save(any())).thenAnswer(i->{ProfileAccount a=i.getArgument(0);
            accountStore.put(a.userId,a); return a;});
        when(accounts.findByReferralCode(anyString())).thenAnswer(i->accountStore.values().stream()
            .filter(a->i.getArgument(0).equals(a.referralCode)).findFirst());
        WalletTransactionRepository tx=mock(WalletTransactionRepository.class);
        when(tx.save(any())).thenAnswer(i->{WalletTransaction t=i.getArgument(0);
            t.id=(long)(txStore.size()+1); txStore.add(t); return t;});
        when(tx.findByIdempotencyKey(anyString())).thenAnswer(i->txStore.stream()
            .filter(t->i.getArgument(0).equals(t.idempotencyKey)).findFirst());
        when(tx.findByUserIdOrderByCreatedAtDescIdDesc(anyLong())).thenAnswer(i->txStore.stream()
            .filter(t->t.userId.equals(i.getArgument(0))).toList());
        AddressRepository addresses=mock(AddressRepository.class);
        when(addresses.save(any())).thenAnswer(i->{Address a=i.getArgument(0);
            if(a.id==null){a.id=(long)(addressStore.size()+1);addressStore.add(a);} return a;});
        when(addresses.findByUserIdOrderByIsDefaultDescIdAsc(anyLong())).thenAnswer(i->addressStore.stream()
            .filter(a->a.userId.equals(i.getArgument(0)))
            .sorted(Comparator.comparing((Address a)->!a.isDefault).thenComparing(a->a.id)).toList());
        when(addresses.findById(anyLong())).thenAnswer(i->addressStore.stream()
            .filter(a->a.id.equals(i.getArgument(0))).findFirst());
        doAnswer(i->{addressStore.removeIf(a->a.id.equals(((Address)i.getArgument(0)).id));return null;})
            .when(addresses).delete(any());
        FavouriteRepository favs=mock(FavouriteRepository.class);
        when(favs.save(any())).thenAnswer(i->{Favourite f=i.getArgument(0);
            f.id=(long)(favStore.size()+1); favStore.add(f); return f;});
        when(favs.findByUserIdAndRestaurantId(anyLong(),anyLong())).thenAnswer(i->favStore.stream()
            .filter(f->f.userId.equals(i.getArgument(0))&&f.restaurantId.equals(i.getArgument(1))).findFirst());
        when(favs.findByUserIdOrderByCreatedAtDesc(anyLong())).thenAnswer(i->favStore.stream()
            .filter(f->f.userId.equals(i.getArgument(0))).toList());
        doAnswer(i->{favStore.removeIf(f->f.userId.equals(i.getArgument(0))
            &&f.restaurantId.equals(i.getArgument(1)));return null;})
            .when(favs).deleteByUserIdAndRestaurantId(anyLong(),anyLong());
        SavedPaymentMethodRepository payMethods=mock(SavedPaymentMethodRepository.class);
        when(payMethods.save(any())).thenAnswer(i->{SavedPaymentMethod m=i.getArgument(0);
            if(m.id==null){m.id=(long)(payStore.size()+1);payStore.add(m);} return m;});
        when(payMethods.findByUserIdOrderByIsDefaultDescCreatedAtDesc(anyLong())).thenAnswer(i->payStore.stream()
            .filter(m->m.userId.equals(i.getArgument(0)))
            .sorted(Comparator.comparing((SavedPaymentMethod m)->!m.isDefault)
                .thenComparing(m->m.id,Comparator.reverseOrder())).toList());
        when(payMethods.findById(anyLong())).thenAnswer(i->payStore.stream()
            .filter(m->m.id.equals(i.getArgument(0))).findFirst());
        doAnswer(i->{payStore.removeIf(m->m.id.equals(((SavedPaymentMethod)i.getArgument(0)).id));return null;})
            .when(payMethods).delete(any());
        AuthClient auth=mock(AuthClient.class); // user()/byReferralCode() return null -> fallback code
        lenient().when(auth.updateUser(anyLong(),any(),any())).thenAnswer(i->
            new AuthClient.AuthUser(i.getArgument(0),i.getArgument(1),i.getArgument(2),"+919876543210","SUVAI7",null));
        CatalogClient catalog=mock(CatalogClient.class);
        return new ProfileService(accounts,addresses,favs,tx,
            mock(ReferralRewardRepository.class),mock(LoyaltyTransactionRepository.class),
            mock(UserSettingsRepository.class),mock(HelpRequestRepository.class),
            payMethods,auth,catalog);
    }
    @Test void walletGuardIdempotencyAndLedger(){
        var svc=svc();
        assertEquals(500,svc.topup(7L,new ProfileService.MoneyRequest(500,null,null,"top-1")).balance());
        // top-up replay with same key does not double-credit
        assertEquals(500,svc.topup(7L,new ProfileService.MoneyRequest(500,null,null,"top-1")).balance());
        var debit=svc.debit(7L,new ProfileService.MoneyRequest(320,"SUV1","Order payment",null));
        assertEquals(-320,debit.amount()); assertEquals(180,debit.balanceAfter());
        // debit replay for same order is idempotent
        assertEquals(180,svc.debit(7L,new ProfileService.MoneyRequest(320,"SUV1","Order payment",null)).balanceAfter());
        // balance guard
        ApiException ex=assertThrows(ApiException.class,
            ()->svc.debit(7L,new ProfileService.MoneyRequest(999,"SUV2","Order payment",null)));
        assertEquals(422,ex.httpStatus()); assertTrue(ex.getMessage().contains("Insufficient"));
        // refund credit restores, also idempotent
        svc.credit(7L,new ProfileService.MoneyRequest(320,"SUV1","Refund","refund-SUV1"));
        assertEquals(500,svc.wallet(7L).balance());
        svc.credit(7L,new ProfileService.MoneyRequest(320,"SUV1","Refund","refund-SUV1"));
        assertEquals(500,svc.wallet(7L).balance());
        assertEquals(3,txStore.size()); // append-only ledger: topup, debit, credit
    }
    @Test void addressDefaultLogic(){
        var svc=svc();
        var home=svc.createAddress(7L,new ProfileService.AddressRequest("Home","4B","OMR",null,"Chennai","600097","Anush","9876543210",null));
        assertTrue(home.isDefault()); // first address becomes default
        var work=svc.createAddress(7L,new ProfileService.AddressRequest("Work","9","ECR",null,"Chennai","600119","Anush","9876543210",true));
        assertTrue(work.isDefault());
        var list=svc.listAddresses(7L);
        assertEquals(1,list.stream().filter(ProfileService.AddressView::isDefault).count());
        assertEquals(work.id(),list.get(0).id());
        svc.setDefaultAddress(7L,home.id());
        assertEquals(home.id(),svc.listAddresses(7L).get(0).id());
        svc.deleteAddress(7L,home.id()); // deleting default promotes the next
        assertTrue(svc.listAddresses(7L).get(0).isDefault());
        assertThrows(ApiException.class,()->svc.setDefaultAddress(99L,work.id()));
    }
    @Test void duplicateAddressCreateIsDeduped(){
        var svc=svc();
        var first=svc.createAddress(7L,new ProfileService.AddressRequest("Home","4B","OMR Road",null,"Chennai","600097","Anush","9876543210",true));
        // Same address again (different case/spacing) must not insert a second row.
        var again=svc.createAddress(7L,new ProfileService.AddressRequest(" home "," 4b ","OMR   Road","Near park"," chennai ","600097","Anush","9876543210",true));
        assertEquals(first.id(),again.id());
        assertEquals(1,svc.listAddresses(7L).size());
        assertTrue(again.isDefault());
        assertEquals("Near park",again.landmark()); // fields updated on the existing row
        // A genuinely different address still creates a new row.
        svc.createAddress(7L,new ProfileService.AddressRequest("Work","9","ECR",null,"Chennai","600119","Anush","9876543210",false));
        assertEquals(2,svc.listAddresses(7L).size());
    }
    @Test void favouriteToggle(){
        var svc=svc();
        assertEquals(true,svc.toggleFavourite(7L,3L,"Biryani House").get("favourite"));
        assertEquals(1,svc.listFavourites(7L).size());
        assertEquals("Biryani House",svc.listFavourites(7L).get(0).name()); // catalog down -> snapshot
        assertEquals(false,svc.toggleFavourite(7L,3L,"Biryani House").get("favourite"));
        assertEquals(0,svc.listFavourites(7L).size());
    }
    @Test void updateProfileValidatesAndDelegatesEmailToAuth(){
        var svc=svc();
        var v=svc.updateProfile(7L,"Anush C","Anush@Example.com");
        assertEquals("Anush C",v.name());
        assertThrows(ApiException.class,()->svc.updateProfile(7L,"Anush","not-an-email"));
        assertThrows(ApiException.class,()->svc.updateProfile(7L," ","a@b.com"));
    }
    @Test void paymentMethodDefaultDedupeAndDeletePromotion(){
        var svc=svc();
        var upi=svc.addPaymentMethod(7L,new ProfileService.PaymentMethodRequest("UPI","My UPI","anush@okhdfc",null));
        assertTrue(upi.isDefault()); // first saved method becomes default
        var card=svc.addPaymentMethod(7L,new ProfileService.PaymentMethodRequest("CARD","HDFC card","4242 4242 4242 4242",null));
        assertFalse(card.isDefault());
        // Re-saving the same UPI (e.g. from checkout) dedupes, no new row.
        var again=svc.addPaymentMethod(7L,new ProfileService.PaymentMethodRequest("UPI","Primary UPI","anush@okhdfc",null));
        assertEquals(upi.id(),again.id()); assertEquals("Primary UPI",again.label());
        assertEquals(2,svc.listPaymentMethods(7L).size());
        // Set card as default: exactly one default, listed first for checkout.
        svc.setDefaultPaymentMethod(7L,card.id());
        var list=svc.listPaymentMethods(7L);
        assertEquals(card.id(),list.get(0).id()); assertTrue(list.get(0).isDefault());
        assertFalse(list.get(1).isDefault());
        // Deleting the default promotes the remaining method.
        svc.deletePaymentMethod(7L,card.id());
        var rest=svc.listPaymentMethods(7L);
        assertEquals(1,rest.size()); assertTrue(rest.get(0).isDefault());
        // Another user's method cannot be defaulted/deleted.
        assertThrows(ApiException.class,()->svc.setDefaultPaymentMethod(8L,rest.get(0).id()));
    }
    @Test void paymentMethodMasking(){
        assertEquals("Card •••• 4242",ProfileService.mask("CARD","4242 4242 4242 4242"));
        String masked=ProfileService.mask("UPI","anush@okhdfc");
        assertTrue(masked.endsWith("@okhdfc")&&masked.contains("*")&&!masked.contains("nush"));
    }
}
