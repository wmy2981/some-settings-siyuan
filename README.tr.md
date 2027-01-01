[English](README.md) | [简体中文](README.zh-CN.md) | [繁體中文](README.zh-TW.md) | [日本語](README.ja.md) | **Türkçe** | [Português](README.pt-BR.md)

# Bazı Ayarlar

> Bir dizi **bağımsız olarak açılıp kapatılabilen** SiYuan iyileştirmesi: her ayar öğesi tek tek etkinleştirilebilir veya devre dışı bırakılabilir.

Geri bildirim ve özellik önerilerinizi bekliyoruz: lütfen [bir sorun bildirin](https://github.com/wmy2981/some-settings-siyuan/issues/new/choose).

## Özellikler

Kategoriler, her ayarın etkilediği yerel SiYuan özelliğine göre belirlenir ve ayarlar panelindeki sekmelerle eşleşir.

### Yapay zekâ

* Aracı panelinde DeepSeek bakiyesi
* Aracı iletisini Enter ile gönder
* Aracının önerdiği istemleri gizle
* Aracı düşünme başlığını sabitle (SiYuan ≤ 3.8.10-alpha.1; sonrasında yerleşik)
* Aracının araç çağrılarında ayrıntı
* Aracı düşüncesini çevir

### Düzenleyici

* Kod dilini hiç anımsama
* Düzenleyicideki bağlantıları Ctrl/⌘ + tıklama ile aç
* Web bağlantısı açmadan önce onayla
* Varlık menüsünde dosya boyutu ve meta veriler
* Eğik çizgi menüsünden assets içinde dosya oluştur
* Kayıt bildirimi yerine yüzen pencere
* Başlık simgesinde başlık düzeyi
* Satır içi kod için kopyalama düğmesi
* Seçim araç çubuğunu gizle

### Belge ağacı

* İlk belge için sabit simge
* Yer imi bir nota açtığında son konuma git
* Açık nota vurgu
* Belge ağacı girinti genişliği (isteğe bağlı: imleç üzerindeyken sola çek)
* Belge ağacı başlıklarında satır içi Markdown (SiYuan ≤ 3.8.10-alpha.1; sonrasında yerleşik)
* Sekme başlıklarında satır içi Markdown (SiYuan ≤ 3.8.10-alpha.1; sonrasında yerleşik)
* Boşta kalan sekmeleri kapat
* Anahat başlık düzeyi sınırı
* Mobil belge ağacı başlık boyutu 3.8.9'a geri
* Günlük notu doğrudan oluştur
* Yeni belgeleri sabit konumda oluştur

### Görünüm

* İletişim kutularının arkasında bulanıklık
* Çıkış ekranı bulanıklığını koru
* Ctrl + tekerlek ile editör yazı boyutunu değiştir
* Daha ince masaüstü komut paneli
* Mobil dock çubuğunun arkasında bulanıklık
* Daha akıcı mobil çubuklar
* Daha yüksek mobil aday paneli
* Mobil çekmece yüksekliği içeriğine uyar
* Mobilde Senkronize et'i her zaman göster
* Mobil açılır listeler için yerel SiYuan görünümü (SiYuan ≤ 3.8.7-alpha.1; sonrasında yerleşik)
* Mobil uzun basma menüsünde etiketler
* Blok simgesini mobilde görünür tut
* Mobil Çık düğmesini gizle

### Bağlantı

* Bağlantı kesildi panelinde yeniden bağlan düğmesi
* Bağlantı kesildikten sonra otomatik yeniden bağlanma

### Ayarlar

* Çıkmadan önce onay iste
* Aliyun OSS kova kullanımı
* Kod parçacıkları için söz dizimi vurgulaması
* Masaüstünde F12 geliştirici araçlarını açar kapatır
* Konsol günlüğü görüntüleyicisi

### Mağaza

* Mağaza paketleri için özel simgeler
* Mağaza paketlerini yazara göre engelle
* Mağaza - İndirildi listelerinde bağış düğmelerini gizle
* Eklenti ayarları çekmecesi mobilde tam ekran açılır

### Bu eklenti

* Ayrıntılı günlük çıktısı
* Kullanılamayan ayarları göster
* Ayarlar panelinde arama
* Masaüstünde ayarlar paneli düzeni (sekmeler veya düz liste)
* Mobilde yeni sekme etkileşimi
* Ayar öğelerini daraltma (yeni özellikler için varsayılan durum, tümünü daralt / genişlet)
* Ayarlar panelinin açılma biçimi (SiYuan ayarını izle, ayrı pencere veya iletişim kutusu)
* Bu eklentinin yapılandırmasını temizle
* Bu eklenti hakkında
* Bu eklentinin yapılandırmasını içe ve dışa aktar

## Kurulum

1. **SiYuan mağazası**: **Ayarlar → Mağaza** bölümünü açın, _Bazı Ayarlar_ paketini bulup kurun; sonraki güncellemeler
   de aynı yoldan gelir.
2. **Sürüm indirme**: [sürümler](https://github.com/wmy2981/some-settings-siyuan/releases) sayfasından
   `package.zip` dosyasını indirip `<workspace>/data/plugins/some-settings-siyuan/` dizinine çıkarın;
   `plugin.json` doğrudan bu klasörde yer alsın, ardından SiYuan'ı yeniden başlatın.
3. **Kaynaktan derleme**: depoyu klonlayın, `pnpm install` ve ardından `pnpm run build` komutlarını çalıştırın
   (Node 24 veya üzeri gerekir); derleme `package.zip` ve düz bir `dist/` oluşturur; `package.zip` dosyasını aynı
   klasöre çıkarın veya `dist/` içeriğini oraya kopyalayın.

### Ayarlar panelini açma

**Ayarlar → Mağaza → İndirildi → Bazı Ayarlar → Ayarlar** bölümünü açın. Tek giriş noktası burasıdır:
eklenti üst çubuk düğmesi, durum çubuğu öğesi ve dock öğesi eklemez. Varsayılan olarak panel, kendi
**Ayarları ayrı bir pencerede aç** ayarınızı izler: açıksa ayrı bir pencerede, kapalıysa her zamanki iletişim kutusunda açılır.
**Bu eklenti → Ayarlar panelinin açılma biçimi** altından, bu ayardan bağımsız olarak ayrı pencereye veya iletişim kutusuna da
sabitleyebilirsiniz. Ayrı bir pencere masaüstü uygulamasını gerektirir; mobilde ve tarayıcıda panel her zaman bir
iletişim kutusu olarak açılır.

## Mobilde iletişim kutuları

SiYuan **3.9.0-rc.1 ve üzeri** sürümlerde bu eklentinin kendi iletişim kutuları ve onay kutuları mobilde alt sayfa
(bottom sheet) olarak açılır ve SiYuan'ın kendi iletişim kutularıyla aynı davranışı gösterir (tutamaç, kapatmak için sürükleme,
yazılımlı klavyeden kaçınma, birleşik dokunma düğmeleri); masaüstünde normal iletişim kutusu olarak kalır. Daha eski SiYuan
sürümlerinde bu arayüz yoktur; bu sürümlerde aynı iletişim kutuları eskisi gibi ekranın ortasında açılır ve tüm özellikler
önceki gibi çalışır.

## Gelişmiş kullanım

* Kendi makinenizde özellik bildirimlerini ve arayüz metinlerini geçersiz kılmak için
  [Kullanıcı düzeyinde bildirim yaması: `.patch.yml`](docs/patch.tr.md) sayfasına bakın.
* Uyumluluk çakışmalarını gidermek amacıyla başka bir SiYuan eklentisinden bu eklentinin ayarlarını açmak, kapatmak veya
  devralmak için [Harici Eklenti Kontrol API'si](docs/api.tr.md) sayfasına bakın.

## Mağaza istatistikleri grafiği

![Mağaza istatistikleri grafiği](https://siyuan-bazaar-stats-graph.sr1.cc.cd/api/chart/wmy2981/some-settings-siyuan?metrics=downloads,rating,ratings&range=all&area=true&lang=en)

## Geliştirme

Node.js 24 veya üzeri gerekir. Depoyu klonladıktan sonra:

```bash
pnpm install --frozen-lockfile # bağımlılıkları kur
pnpm run dev         # kaynakları izle, index.js / index.css / i18n dosyalarını depo köküne yaz
pnpm run build       # özellik bildirimlerini doğrula, ardından dist/ ve package.zip oluştur
pnpm run check       # yalnızca özellik bildirimlerini ve tüm dil dosyalarını doğrula
pnpm run typecheck   # TypeScript tür denetimi
pnpm run lint        # ESLint
pnpm run format      # dprint ile biçimlendir (format:check yalnızca denetler)
pnpm test            # birim testleri (vitest)
```

## Lisans

[AGPL-3.0-or-later](./LICENSE)

Eklentiyle birlikte sunulan üçüncü taraf içerikler ve eklentiyi derlemek ve test etmek için kullanılan araçlar
[üçüncü taraf bildirimleri](./THIRD_PARTY_NOTICES.md) sayfasında listelenir.
