# Herdr Agent HQ

[English](README.md)

Herdr Agent HQ, çok sayıda kodlama ajanını birlikte yürütmek için: seni bekleyenler, kimin kimle çalıştığını gösteren harita ve proje, kota, token, tasarruf, beceri ve makine panoları sunan bir Herdr masaüstü uygulaması modu ve yerleşimidir. Herdr'ın yerleşik panolarıyla çalışır; Pixel HQ gerekmez.

![Herdr Agent HQ: hangi ajanın seni beklediğini gör](preview.png)

![Harita](docs/screens/map.png)

## Ekranlar

| Ekran | Gösterdikleri |
|---|---|
| Bugün | Açılış ekranı: proje başına CI, birleşmeye hazır PR ve yayınlanmamış commit, kendi koşucuların, son 24 saat ve günü gelen Orbit görevleri. |
| Çalışma | Herdr terminalleri, sekmeleri, panoları, dosyaları ve değişiklikleri; pano başlıklarında ajan rolü ve durumu. Yan panelde git geçmişi (commit grafiği, dal ve etiket kartları, sağ tık işlemleri) ve deponun GitHub issue'ları da var. |
| Harita | Her ajan kendi yerinde durur: durumu, ne yaptığı, bağlam doluluğu ve yardımcı ajanları görünür. Son bir saatte yazışanlar çizgiyle bağlanır; kesik çizgi yanıtsız sorudur. Yanında seni bekleyenler (korumalı yanıtla) ve son olanlar yer alır. Kartı sürükleyip taşıyabilir, köşesinden çekip büyütebilir, tıklayıp yalnız onun ilişkilerini görebilirsin. |
| Projeler | Proje başına altı köşe (test, hız, kalıcılık, özerklik, bütçe, düzen), en zayıfı adıyla; haftada birleşen PR. |
| Kullanım | Claude, Codex, Antigravity ve Copilot kota pencereleri ve tahminleri; ayrıca proje, gün ve modele göre token ve tahmini API liste fiyatı maliyetleri. |
| Tasarruf | [rtk](https://github.com/rtk-ai/rtk) ile komut ve ajan bazında kurtarılan tokenlar; [context-mode](https://github.com/mksglu/context-mode)'un ajan bağlamı dışında tuttuğu baytlar, gün ve araç bazında; ajan başına rtk, ponytail ve context-mode kapsamı. |
| Skillshare | Beceri dağıtımı, ajanlarda kurulu beceriler ve bağlam maliyetleri. |
| Ops | Bağlı makinelerde CPU, bellek, disk ve ajanlar; ayrıca 24 saat içinde çalışacak yerel zamanlanmış işler. |

Üst çubuk etkin deponun dalını, uzak dalını, gönderilecek/alınacak commit sayısını, çalışma ağacı değişikliklerini ve worktree sayısını gösterir. Ekran görüntüleri: [kullanım](docs/screens/usage.png), [tasarruf](docs/screens/savings.png), [beceriler](docs/screens/skillshare.png), [ops](docs/screens/ops.png).

## Kurulum

Gerekenler: Herdr masaüstü uygulaması ve `python3`.

```sh
git clone https://github.com/dogancanyildiz/herdr-agent-hq.git
cd herdr-agent-hq
./install.sh
herdr-app do layout.switch --name agent-hq
```

Kurucu modları (`hq`, `hq-tabs`, `hq-toast`, `hq-graph`, `hq-issues`), yerleşimi ve temaları Herdr yapılandırma klasörüne, `hq-send` yardımcısını `~/.local/bin` klasörüne kopyalar. Herdr değişen dosyaları otomatik yeniler. Yerleşimler arasında `ctrl-shift-l` ile geçebilirsiniz. `herdr-app do hq.demo` örnek veriyi açıp kapatır.

Üst çubuktaki ☀/☾ düğmesi açık ve koyu arasında geçirir; yanındaki ▾ altı temayı (Buz, Kağıt, Beyaz, Gece, Macchiato, Marka) ve "Mac'i izle" seçeneğini açar. Geçiş Herdr'ın kendi `settings.json` dosyasındaki `appearance` ayarıdır; açık ve koyu teması olan öbür yerleşimler de onu izler. Açık modda yerleşim `minimum_contrast` değerini 3'e çıkarır, böylece koyu tema renkleri kullanan terminal programları okunur kalır; kendi değeriniz koyu modda geri gelir. Geri alma bu yerleşim açıkken çalışır: açık moddayken başka yerleşime geçecek ya da kaldıracaksanız önce koyuya dönün.

Etiketli bir git klonundan `./install.sh` çalıştırıldıktan sonra daha yeni bir etiket durum çubuğunda çip olarak görünür (`v0.2.0 → v0.3.0`); güncellemek için ona tıklayın. Etiketi olmayan bir klonda (describe yalnız bir commit hash'i döner) çip hiç çıkmaz.

İlk açılışta dil seçin veya daha sonra **Marka menüsü → Language…** yolunu kullanın. Çeviriler `mods/hq/i18n/` altındadır; [Çeviri rehberine](docs/TRANSLATING.md) bakın.

### Kısayollar (isteğe bağlı)

`./install.sh --keys`, yalnız bu yerleşimde geçerli `ctrl-shift-m` (sesle istem) kısayolunu ekler. Zaten
kullandığınız bir tuşu hiçbir zaman değiştirmez. İsteğe bağlıdır, çünkü Herdr düzenlenmiş bir `keys.json`'a kendi yeni
varsayılan kısayollarını artık eklemez.

### Platform desteği

| Özellik | macOS | Linux / Windows |
|---|---|---|
| Bugün, Harita, Projeler, kenar çubuğu, Kullanım, Tasarruf, Skillshare, Ops | var | var (Ops CPU'su `ps` kullanır; olmayan makinede "—") |
| Sesle istem (ffmpeg `avfoundation` + whisper.cpp) | var | gizli |
| Spotify şeridi (AppleScript) | var | gizli |
| Bekleyen ajan için Dock rozeti | var | Herdr'ın desteklediği yerde |

### Orbit görevleri (isteğe bağlı, macOS)

Orbit'te salt okunur bir anahtar (`tasks:read`) oluşturup anahtarlığa kaydedin; komut anahtarı kendisi sorar, kabuk geçmişine yazılmaz:

```sh
security add-generic-password -s hq-orbit -a https://<orbit-adresi>/mcp -w
```

Agent HQ anahtarı yalnız bu adrese gönderir ve yalnız görev listesini okur. Bağlantıyı kesmek için: `security delete-generic-password -s hq-orbit`.

## Organizasyon modeli

Harita ve kenar çubuğu, Herdr'ın canlı alanlarından ve ajan terminal etiketlerinden oluşturulur; ayrı bir proje kaydı tutmaz. Ops alanları ve uzak makine alanları Ops altına, Development alanı ortak odasına, diğer alanlar Development projelerine girer. `org.role` ajanın rolünü belirler; yoksa sekme adı kullanılır. `org.role=lead` etiketli ajan alanı yönetir; yoksa ilk Claude ajanı yönetir. `org.dept` ve `org.project` otomatik yerleşimi geçersiz kılar. Organizasyon kenar çubuğundan bölüm oluşturabilir, bölüm başlıklarını sürükleyerek sıralayabilir, proje satırlarını sürükleyerek bölüm içinde sıralayabilir ya da başka bölüme taşıyabilir, proje atayabilir ve ajan taşıyabilirsiniz. Ortak atamalar Herdr mod durumunda tutulur; eşleme kuralları [veri sözleşmesinde](docs/CONTRACT.md) açıklanır.

## Veri ve gizlilik

Toplayıcı aşağıdaki yerel kaynakları okur ve yalnızca pencere görünürken çalışır:

| Veri | Kaynak |
|---|---|
| Claude kotası | Claude CLI kullanım sorgusu |
| Codex kotası | `codex app-server` oran sınırları |
| Antigravity kotası | `agy -p /usage` |
| Bir CLI'ın öbür hesapları | `alias agy2='HOME=~/.agy2 agy'` gibi kabuk alias'ları, `$SHELL -ic alias` ile okunur; her birinin kendi kota satırı ve ajan başlatırken kendi seçeneği olur |
| Copilot kotası | `gh api /copilot_internal/user` |
| Token ve maliyet | Yerel Claude, Codex ve Antigravity oturum kayıtları |
| rtk | `rtk gain` ve hook dosyalarının varlığı |
| context-mode | Kendi yerel `~/.context-mode/projects/*/context.db` dosyaları, salt okunur açılır |
| Skillshare | `skillshare status`, `list`, `plugin list` ve `trash list` |
| Makine ölçümleri | Yerel ve bağlı makinelerde kısa ölçüm betikleri |
| Bugün ve Projeler | Açık depolarda `git` ve salt okunur `gh` |
| Orbit görevleri (isteğe bağlı) | Orbit'in HTTPS adresi; yalnız anahtar zincirinde `hq-orbit` anahtarı varsa |
| Güncelleme denetimi | Kurulumun klonunda `git ls-remote --tags`, en çok 6 saatte bir |

Yardımcı betikler, bir istisna dışında, kimlik bilgisi okumaz ve kendileri ağ bağlantısı açmaz: macOS anahtar zincirine `hq-orbit` anahtarı eklersen Orbit betiği onu okur ve açık görevlerini o adresten ister. Çalıştırdıkları komut satırı araçları (`claude`, `codex`, `agy`, `gh`, `skillshare`, `git`) kendi ağ işlerini yapar. Copilot uç noktası belgelenmemiştir ve yalnızca belirteci saklayan `gh` üzerinden çağrılır. Cursor kotası kapalıdır. Token maliyetleri abonelik ücreti değil, API liste fiyatına göre tahmindir. Üst çubuk, git geçmişi paneli ve Issue'lar paneli de gösterilen depoda `git` ve `gh` çalıştırır.

Sesle istem isteğe bağlıdır ve macOS'ta yerel `ffmpeg` ile `whisper.cpp` içindeki `whisper-cli`'ı kullanır. İki aracı da kurduktan sonra modeli beklenen konuma indirin:

```sh
mkdir -p ~/.cache/whisper
curl -L https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo.bin -o ~/.cache/whisper/ggml-large-v3-turbo.bin
```

Kayıtlar yazıya çevrildikten sonra silinir.

Spotify durum şeridi yalnızca macOS'ta çalışır. Çalışan Spotify uygulamasını AppleScript ile okur ve kontrol eder; hesap kimlik bilgisi veya ağ API'si kullanmaz. macOS, Herdr'ın Spotify'ı denetlemesine izin vermenizi isteyebilir.

Gönderen ajanı ve mesaj zamanını gönderimden önce alıcı terminaline etiketlemek için proje kurucusuyla `hq-send` aracını kurun. Harita, Claude Code oturumları arasındaki mesajları bu bilgisayardaki kendi günlüklerinden okur; öbür programlarda bu etiketi kullanır. macOS Dock rozeti, engellenmiş ajanların sayısını gösterir.

## Geliştirme

```sh
herdr-app check mods/hq
node --test 'mods/**/*.test.mjs'
(cd mods/hq/helpers && python3 -I -m unittest)
```

Kurulum, biçem ve çekme isteği rehberi için [CONTRIBUTING.md](CONTRIBUTING.md) dosyasına bakın.

## Teşekkür

Karakter çizimleri, marka, durum çubuğu, pano başlığı, sekmeler ve bildirim altyapısı MIT lisanslı [Pixel HQ](https://github.com/bnhan2710/pixel-hq)'dan gelir; atıf [docs/LICENSE-pixel-hq](docs/LICENSE-pixel-hq) dosyasında korunmuştur. Kullanım panosu [herdr-powertools](https://github.com/stefanoginella/herdr-powertools)'tan, kota kaynakları [herdr-usage-limits](https://github.com/nozikov/herdr-usage-limits)'ten esinlenmiştir. Tema renkleri okunurluk için ayarlandı; Macchiato [Catppuccin](https://github.com/catppuccin/catppuccin)'den başlar, Gece Palenight'tan, Beyaz GitHub Light'tan, Kağıt [Flexoki](https://github.com/kepano/flexoki)'den esinlenir. Git geçmişi paneli (`mods/hq-graph`), Rabeeh T A'nın MIT lisanslı [herdr-git-graph](https://github.com/rabeeh-ta/herdr-git-graph) modunun, Issue'lar paneli (`mods/hq-issues`) de Jankees van Woezik'in MIT lisanslı [herdr-issues](https://github.com/jankeesvw/herdr-issues) modunun yeniden adlandırılmış bir kopyasıdır; bkz. [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
