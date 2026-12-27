const VOWELS = "aeıioöuü";
const ACC_BUF = { a: "ı", ı: "ı", e: "i", i: "i", o: "u", u: "u", ö: "ü", ü: "ü" };
const SOFTEN = { p: "b", ç: "c", t: "d", k: "ğ" };

/** Last vowel of a Turkish word (for suffix harmony). */
function lastVowel(s) {
  let lastV = "e";
  for (let i = s.length - 1; i >= 0; i--) {
    const ch = s[i].toLocaleLowerCase("tr");
    if (VOWELS.includes(ch)) { lastV = ch; break; }
  }
  return lastV;
}

/** Accusative buffer vowel from last stem vowel. */
function accBuf(v) {
  return ACC_BUF[v] || "i";
}

/**
 * Turkish accusative. Numbers get an apostrophe (30 → 30'u).
 * Softens p/ç/t/k before a vowel suffix (kapak → kapağı).
 */
function turkishAccusative(word) {
  const s = String(word || "").trim();
  if (!s) return s;
  if (/\d$/.test(s)) {
    // Read the trailing number's ones/tens for harmony; default ı-class.
    const m = /(\d+)$/.exec(s);
    const n = Number(m[1]);
    const ones = n % 10;
    const tens = Math.floor(n / 10) % 10;
    // Pronunciation last vowel ≈ ones digit, else tens: 0/9→ı, 1/4/7→i, 2/8→i, 3/5→ü, 6→ı
    const NUM_V = { 0: "ı", 1: "i", 2: "i", 3: "ü", 4: "e", 5: "e", 6: "ı", 7: "i", 8: "i", 9: "u" };
    const TEN_V = { 1: "o", 2: "i", 3: "u", 4: "ı", 5: "i", 6: "ı", 7: "i", 8: "e", 9: "a" };
    const v = ones !== 0 ? NUM_V[ones] : (tens !== 0 ? TEN_V[tens] : "ü");
    return `${s}'${accBuf(v)}`;
  }
  let stem = s;
  let last = stem.slice(-1);
  const lower = last.toLocaleLowerCase("tr");
  if (SOFTEN[lower] && stem.length > 1) {
    const soft = SOFTEN[lower];
    stem = stem.slice(0, -1) + (last === lower ? soft : soft.toLocaleUpperCase("tr"));
    last = stem.slice(-1);
  }
  const buf = accBuf(lastVowel(stem));
  if (VOWELS.includes(last.toLocaleLowerCase("tr"))) return `${stem}y${buf}`;
  return `${stem}${buf}`;
}

/**
 * Dative suffix for a percent number: 60→a, 40→a, 7→ye, 0→a, 94→e.
 * Based on the last non-zero digit's Turkish pronunciation.
 */
function turkishPercentDative(n) {
  const abs = Math.abs(Math.round(Number(n) || 0));
  const ONES = { 0: "a", 1: "e", 2: "ye", 3: "e", 4: "e", 5: "e", 6: "ya", 7: "ye", 8: "e", 9: "a" };
  const TENS = { 1: "a", 2: "ye", 3: "a", 4: "a", 5: "ye", 6: "a", 7: "e", 8: "e", 9: "a" };
  if (abs === 0) return "a";
  if (abs % 100 === 0) return "e"; // 100, 200…
  const ones = abs % 10;
  const tens = Math.floor(abs / 10) % 10;
  if (ones !== 0) return ONES[ones];
  if (tens !== 0) return TENS[tens];
  return "e";
}


export default {
  code: "tr", name: "Turkish", native: "Türkçe",
  plural: (n) => n === 1 ? "one" : "other",
  fmt: { turkishAccusative, turkishPercentDative, periodWords: (limit) => { const dur = Number(limit?.duration_ms), label = String(limit?.label || ""), days = Number(limit?.days) || (dur > 0 ? dur / 864e5 : (Number((/(\d+)\s*gün/i.exec(label) || [])[1]) || 7)), nearWeek = !(days > 0) || Math.abs(days - 7) < 1; if (nearWeek) return { noun:"hafta", accusative:"haftayı", this:"bu hafta", of:"haftanın", short:"hafta", days:7 }; const raw = label.split("·").pop().trim() || `${days} günlük`, noun = /pencere/i.test(raw) ? raw : `${raw} pencere`; return { noun, accusative:turkishAccusative(noun), this:"bu pencere", of:"pencerenin", short:raw, days }; } },
  strings: {
    "nav.workview": "ÇALIŞMA", "nav.floor": "ŞİRKET", "nav.usage": "KULLANIM", "nav.save": "TASARRUF", "nav.skills": "SKILLSHARE", "nav.ops": "OPS",
    "nav.noRepo": "depo değil", "nav.repo": "depo", "nav.branch": "dal", "nav.remote": "uzak", "nav.none": "yok", "nav.changes": "değişiklik", "nav.startupError": "Başlangıç: {message}", "nav.error": "hq.{kind}",
    "brand.renameHint": "Değiştirmek için tıkla", "brand.settings": "AYARLAR", "brand.addMachine": "MAKİNE EKLE", "brand.search": "Ara", "brand.collapse": "Kenar çubuğunu daralt", "brand.menu": "Marka seçenekleri", "brand.language": "Dil…", "brand.rename": "Yeniden adlandır…", "brand.renameTop": "Üst satırı yeniden adlandır", "brand.renameName": "Adı değiştir", "brand.edit": "Markayı düzenle", "brand.renamePrompt": "Bir marka satırı seç", "brand.languageTitle": "Dil",
    "status.thisComputer": "bu bilgisayar", "status.commands": "KOMUTLAR", "status.working": "çalışıyor", "status.blocked": "bekliyor", "status.done": "bitti", "status.idle": "boşta",
    "update.tooltip": "Yeni sürüm — güncellemek için tıkla", "update.running": "Güncelleniyor…", "update.title": "Güncelleme", "update.voiceBusy": "Güncellemeden önce ses kaydını durdur", "update.failed": "Güncelleme başarısız", "update.failedLog": "Güncelleme başarısız — ~/.cache/hq/update.log", "update.notInHead": "{version} bu klonun dalında yok. Klonu etiketi içeren dala geçirin (genelde main).",
    "pane.rename": "Adı değiştir", "pane.changeRole": "Rolü değiştir", "pane.roleWriteFailed": "Rol yazılamadı", "pane.moveAgent": "Ajanı taşı", "pane.splitRight": "Sağa böl", "pane.splitDown": "Aşağı böl", "pane.zoomOut": "Küçült", "pane.zoomIn": "Büyüt", "pane.close": "Kapat", "pane.terminal": "Terminal", "pane.roleLead": "Şef", "pane.roleFrontend": "Frontend", "pane.roleBackend": "Backend", "pane.roleDevops": "DevOps", "pane.roleTest": "Test", "pane.roleDocs": "Docs", "pane.roleReview": "İnceleme",
    "tree.newDepartment": "+ bölüm", "tree.newProject": "+ proje", "tree.departmentName": "bölüm adı", "tree.chooseFolder": "Var olan klasörü seç…", "tree.pickFolderPrompt": "Seç", "tree.folderIsRoom": "{name} bir bölüm odası; yerinde kalıyor.", "tree.openFailed": "{folder} proje olarak açılamadı.", "tree.projectName": "proje adı", "tree.moveProject": "Başka bölüme taşı", "tree.moveAgent": "Ajanı taşı", "tree.addProject": "Bu bölüme proje aç", "tree.removeDepartment": "Bölümü kaldır (projeleri eski yerine döner)", "tree.empty": "boş · proje taşıyabilirsin", "tree.newProjectLabel": "yeni proje → {name}", "tree.projectMachine": "makine: {name}", "tree.remoteHint": "ad ya da oradaki klasör: /yol, ~/yol", "tree.machineGone": "{name} artık bağlı değil.", "tree.moveDepartment": "BÖLÜME TAŞI", "tree.room": "{name} odası", "tree.shared": "Ortak alan", "tree.reset": "Kendi yerine döndür", "tree.moveFailed": "bölüm alanı açılamadı",
    "agentMenu.moving": "TAŞINIYOR…", "agentMenu.move": "TAŞI", "agentMenu.shared": "Ortak alan", "agentMenu.reset": "Kendi yerine döndür", "agentMenu.labelFailed": "hc label başarısız", "agentMenu.moveFailed": "Ajan taşınamadı",
    "voice.title": "Sesle istem", "voice.startup": "Başlangıç: {message}", "voice.micError": "Mikrofon açılamadı (izin?)", "voice.recordingMissing": "Kayıt süreci bulunamadı", "voice.fileMissing": "Kayıt dosyası bulunamadı", "voice.whisperFailed": "Ses yazıya çevrilemedi; whisper-cli ve modeli kontrol edin", "voice.noSpeech": "Konuşma algılanmadı", "voice.clipboard": "Metin panoda, ⌘V ile yapıştır", "voice.busy": "Başka bir bölmede kayıt sürüyor", "voice.selectAgent": "Önce bir ajan seç", "voice.stop": "Kaydı durdur ve yazıya çevir", "voice.write": "Sesle istem yaz", "voice.transcribing": "Ses yazıya çevriliyor", "voice.recording": "KAYIT", "voice.transcribingShort": "ÇEVRİLİYOR", "voice.label": "SES", "voice.statusTooltip": "Seçili ajana sesle yaz (⌃⇧M)", "voice.error": "Sesle istem", "voice.microphone": "Mikrofon açılamadı (izin?)",
    "spotify.closed": "Spotify kapalı", "spotify.permission": "Spotify izni yok", "spotify.permissionHint": "Sistem Ayarları → Gizlilik ve Güvenlik → Otomasyon: Herdr için Spotify'ı aç", "spotify.unknown": "Reklam ya da bilinmeyen parça", "spotify.previous": "Önceki parça", "spotify.playPause": "Oynat / duraklat", "spotify.next": "Sonraki parça", "spotify.sampleTrack": "Örnek Şarkı", "spotify.sampleArtist": "Örnek Sanatçı",
    "picker.title": "Choose your language / Dilini seç", "picker.language": "Dil", "picker.choose": "Dilini seç", "picker.english": "İngilizce", "picker.turkish": "Türkçe", "common.language": "Dil", "common.rename": "Yeniden adlandır", "common.copied": "KOPYALANDI", "common.copy": "KOPYALA", "common.loginRequired": "{name} için giriş gerekli", "common.noRole": "hq: rol yok \"{role}\"",
    "usage.noData":"Kota ve token verisi yok", "usage.noQuota":"Kota okunamadı", "usage.noTokens":"Token verisi yok", "usage.costNote":"Maliyet API liste fiyatı karşılığıdır (abonelik faturası değil).", "usage.costLine":"{tokens} token · ≈ ${cost} API karşılığı", "usage.noPrice":"fiyat yok", "usage.burnNow":"Şu an yakan · son saat", "usage.range24h":"24 saat", "usage.range7d":"7 gün", "usage.range30d":"30 gün", "usage.day.sun":"Paz", "usage.day.mon":"Pzt", "usage.day.tue":"Sal", "usage.day.wed":"Çar", "usage.day.thu":"Per", "usage.day.fri":"Cum", "usage.day.sat":"Cmt", "usage.rangeAll":"Tümü",
    "boards.resetNow":"şimdi", "boards.resetMinutes":"{minutes} dk", "boards.resetHoursMinutes":"{hours} sa {minutes} dk", "boards.resetAt":"{weekday} {time}", "boards.weekday.sun":"Pazar", "boards.weekday.mon":"Pazartesi", "boards.weekday.tue":"Salı", "boards.weekday.wed":"Çarşamba", "boards.weekday.thu":"Perşembe", "boards.weekday.fri":"Cuma", "boards.weekday.sat":"Cumartesi",
    "quota.days":"{days} günlük", "quota.otherModels":"Diğer modeller", "tokens.other":"diğer",
     "skills.kind.skill":"beceri", "skills.kind.plugin":"eklenti", "skills.kind.hook":"hook", "skills.matrix.skill":"Beceri", "skills.matrix.hook":"Hook", "skills.dashboardError":"Skillshare arayüzü açılamadı", "skills.dashboard":"Tam arayüz ↗", "skills.missing":"Skillshare verisi yok", "skills.context.provider.claude":"Claude Code", "skills.context.provider.other":"Diğer ajanlar", "skills.context.mode.always":"her zaman", "skills.context.mode.on_demand":"istenince", "skills.error":"Skillshare: {message}", "skills.source.external":"Skillshare dışı", "skills.source.github":"GitHub", "skills.source.local":"yerel", "skills.reachTargets":"{count} hedef", "skills.reachAgents":"{count} ajan",
    "panels.targetsAll":"{count} hedefin hepsi eşit.", "panels.targetsSome":"{count} hedef eşit değil.", "panels.justNow":"az önce", "panels.hoursAgo":"{count} saat önce", "panels.hourAgo":"1 saat önce", "panels.versionReady":"Skillshare {latest} çıktı.", "panels.versionInstalled":"Kurulu olan {version}.", "panels.versionCurrent":"Skillshare {version} güncel.", "panels.sameVersion":"Kurulu sürüm en son sürümle aynı.", "panels.skillsPlugins":"{skills} beceri ve {plugins} eklenti tek kaynaktan dağıtılıyor.", "panels.lastSync":"Son eşitleme {ago}.",
    "git.detached": "ayrık HEAD",
    "git.age.now": "şimdi", "git.age.m": "{n} dk", "git.age.h": "{n} sa", "git.age.d": "{n} gün", "git.age.w": "{n} hf",
    "nav.repoTip": "Geçmiş", "nav.syncTip": "Push, pull, fetch · {upstream}", "nav.publish": "yayınla", "nav.publishTip": "Bu dalın upstream'i yok: origin'e gönder",
    "nav.gh.missing": "Bu makinede gh kurulu değil", "nav.gh.auth": "gh'ye giriş yapılmamış: gh auth login çalıştır", "nav.gh.error": "gh hata verdi: {why}",
    "nav.newPr": "+ PR", "nav.newPrTip": "Bu dalın pull request'i yok", "nav.ci.ok": "yeşil", "nav.ci.fail": "kırmızı", "nav.ci.run": "sürüyor", "nav.ci.none": "koşu yok",
    "gitpop.branches": "Dallar · {repo}", "gitpop.search": "Dal ara ya da yeni dal adı yaz…", "gitpop.localName": "Yerel dal adı",
    "gitpop.yes": "Evet", "gitpop.cancel": "Vazgeç", "gitpop.gone": "silinmiş", "gitpop.fetchShort": "fetch ↻",
    "gitpop.trackAsk": "{name} dalını izleyen yerel dal aç:", "gitpop.trackYes": "Aç ve geç",
    "gitpop.stashAsk": "Bütün yerel değişiklikler (izlenmeyenler de) stash'lensin, sonra {name} dalına geçilsin mi?", "gitpop.stashSwitch": "Stash'le ve geç…",
    "gitpop.dirty": "{n} commit'lenmemiş değişiklik var. Geçişte yanında gelir; git reddederse stash'leyebilirsin.",
    "gitpop.working": "Çalışıyor…", "gitpop.loading": "Dallar okunuyor…", "gitpop.local": "Yerel", "gitpop.remoteOnly": "Yalnız uzakta",
    "gitpop.more": "{n} tane daha: süzmek için yaz", "gitpop.createHere": "+ {name} dalını burada aç",
    "gitpop.switch": "Geç", "gitpop.newHere": "+ Yeni dal buradan", "gitpop.newTip": "Yeni adı arama kutusuna yaz", "gitpop.openWorktree": "Worktree'de aç", "gitpop.startAgent": "Ajanla başlat…", "gitpop.startAgentTip": "Bu dalda bir ajan: dalın worktree'si varsa orada, yoksa yeni bir worktree'de", "gitpop.agentAsk": "{name} dalında hangi ajan başlasın?", "gitpop.noAgents": "Bu makinede yüklü ajan yok.",
    "gitpop.push": "Push · {n} commit", "gitpop.nothingOut": "gönderilecek yok", "gitpop.pull": "Pull (rebase)",
    "gitpop.incoming": "{n} gelen", "gitpop.nothingIn": "gelen yok", "gitpop.fetch": "Fetch",
    "gitpop.stash": "Stash · {n} değişiklik", "gitpop.publish": "{branch} dalını origin'e yayınla", "gitpop.suggested": "ilk öneri",
    "gitpop.pushAsk": "{n} commit {upstream} dalına gönderilsin mi?", "gitpop.pullAsk": "{upstream} çekilsin ve commit'lerin üstüne rebase edilsin mi?",
    "gitpop.stashAllAsk": "{n} değişiklik (izlenmeyen dosyalar da) stash'lensin mi?", "gitpop.publishAsk": "{branch} origin'e gönderilsin ve izlensin mi?",
    "gitpop.done.push": "Gönderildi.", "gitpop.done.pull": "Çekildi.", "gitpop.done.fetch": "Fetch yapıldı.", "gitpop.done.stash": "Stash'lendi.", "gitpop.done.publish": "Yayınlandı.",
    "gitpop.gitFailed": "git hata verdi", "gitpop.worktreeTag": "worktree", "gitpop.stashedNote": "Değişikliklerin stash'te güvende (stash@{0}, \"hq: before switching to {name}\"). Geri almak için: git stash pop.",
    "gitpop.branchMoved": "Çalıştırılmadı: checkout artık {was} değil, {now}. Menüyü yeniden aç.", "gitpop.fetchedAgo": "son fetch: {ago}", "gitpop.neverFetched": "hiç fetch yapılmadı",
    "pr.ghFailed": "gh hata verdi", "pr.hcFailed": "hc send hata verdi", "pr.mergeNotReady": "Hazır değil: {why}. Yine de birleştirilsin mi?",
    "pr.rerunAsk": "{id} numaralı çalışmanın başarısız işleri yeniden koşulsun mu?", "pr.readyAsk": "Bu pull request incelemeye hazır yapılsın mı?", "pr.draftAsk": "Bu pull request taslağa alınsın mı?",
    "pr.dur.s": "{n} sn", "pr.dur.m": "{n} dk", "pr.dur.h": "{n} sa", "pr.log": "günlük",
    "pr.state.open": "açık", "pr.state.draft": "taslak", "pr.state.merged": "birleşti", "pr.state.closed": "kapalı",
    "pr.none": "Pull request yok · {branch}", "pr.noneBody": "Bu daldan taslak bir pull request aç; başlık ve açıklama commit'lerden alınır.",
    "pr.create": "Taslak PR aç", "pr.createAsk": "Bu dal için gh pr create --fill --draft çalıştırılsın mı?",
    "pr.why.none": "pull request yok", "pr.why.merged": "zaten birleşti", "pr.why.closed": "kapalı", "pr.why.draft": "taslak: önce hazır yap", "pr.why.conflicts": "taban dalla çakışıyor",
    "pr.why.checksFailed": "kontrol kırmızı: {detail}", "pr.why.checksPending": "kontroller sürüyor ({detail})", "pr.why.changesRequested": "değişiklik istendi", "pr.why.reviewRequired": "inceleme gerekli",
    "pr.why.behind": "{detail} dalının gerisinde: dalı güncelle", "pr.why.blocked": "dal koruması engelliyor", "pr.why.unknown": "GitHub birleşebilirliği hâlâ hesaplıyor", "pr.why.ready": "birleşmeye hazır", "pr.why.readyNoChecks": "birleşebilir, ama hiç kontrol koşmadı",
    "pr.review.APPROVED": "onaylandı", "pr.review.CHANGES_REQUESTED": "değişiklik istendi", "pr.review.REVIEW_REQUIRED": "inceleme gerekli", "pr.review.none": "istenmedi",
    "pr.mergeLoading": "Deponun birleştirme yöntemleri okunuyor…", "pr.mergeAsk": "#{n}, {base} dalına birleştirilsin mi? Yöntem seç:", "pr.mergeNone": "Bu depo için birleştirme yöntemi okunamadı.",
    "pr.method.merge": "Merge commit", "pr.method.squash": "Squash", "pr.method.rebase": "Rebase",
    "pr.openWeb": "GitHub'da aç ↗", "pr.branch": "dal", "pr.size": "boyut", "pr.files": "· {n} dosya", "pr.reviewLabel": "inceleme", "pr.merge": "birleşme", "pr.agent": "ajan", "pr.noAgent": "bu dalda ajan yok",
    "pr.checks": "Kontroller", "pr.runs": "Son çalışmalar · bu dal", "pr.send": "Hatayı ajana gönder", "pr.sendNoAgent": "Bu dalda çalışan ajan yok", "pr.sendNoFailure": "Bu dalda başarısız çalışma yok",
    "pr.sendAsk": "Başarısız “{run}” çalışmasının günlüğü {agent} ajanına gönderilsin mi?", "pr.sendYes": "Gönder",
    "pr.rerun": "Yeniden koş", "pr.ready": "İncelemeye hazır", "pr.toDraft": "Taslağa al", "pr.mergeBtn": "Birleştir…",
    "pr.done.ready": "İncelemeye hazır yapıldı.", "pr.done.draft": "Taslağa alındı.", "pr.done.rerun": "Başarısız işler yeniden koşuyor.", "pr.done.sent": "Hata ajana gönderildi.", "pr.done.merged": "Birleştirildi.", "pr.done.created": "Taslak PR açıldı: {url}",
    "spaceOps.terminal_closed": "Terminal kapalı",
    "spaceOps.terminal_park_failed": "Terminal sekmeden ayrılamadı (hc ls ile bulunur)",
    "spaceOps.terminal_moved_elsewhere": "Sekme başka bir alanda açıldı",
    "spaceOps.terminal_open_failed": "Sekme açılamadı (hc ls ile bulunur)",
    "floor.hireAgent": "+ ajan aç", "floor.noAgents": "Kurulu ajan yok",
    "floor.hireTitle": "Ajan aç · {seat}",
    "org.department": "bölüm",
    "org.project": "proje",
    "org.shared": "Ortak Alan",
    "org.development": "Development",
    "org.ops": "Ops",
    "org.empty": "boş",
    "org.breakReview": "mola · inceleme",
    "org.people": { one: "{n} kişi", other: "{n} kişi" },
    "org.role.lead": "Şef",
    "org.role.review": "İnceleme",
    "org.role.more": "Diğer roller",
    "floor.pickRole": "+ rol seç", "floor.hirePick": "Ajan aç · rol seç",
    "org.role.helper": "Yardımcı",
    "org.role.monitor": "İzleme",
    "org.role.break": "Mola",
    "org.role.agent": "Ajan",
    "org.role.generalLead": "Genel şef",
    "org.role.onCall": "Nöbetçi",
    "org.role.frontend": "Frontend",
    "org.role.backend": "Backend",
    "org.role.devops": "DevOps",
    "org.role.test": "Test",
    "org.role.docs": "Docs",
    "units.hour": "sa", "units.minute": "dk", "units.day": "gün", "units.perHour": "/sa",
    "ops.fact.load": "yük",
    "floor.meetingHeading": "Şefler burada buluşur:",
    "floor.meetingSubheading": "devir, karar, inceleme",
    "floor.goToTerminal": "Terminale git",
    "floor.peek": "Gözat",
    "asks.open": "Bekleyen ajanların sorularını göster", "asks.all": "tüm sorular", "asks.title": "Seni bekleyenler · {n}",
    "asks.waiting": "{age} bekliyor", "asks.reading": "Terminal okunuyor…", "asks.unreadable": "Terminal okunamadı.",
    "asks.blank": "Terminalde metin yok.", "asks.none": "Seni bekleyen ajan yok.", "asks.reply": "Yanıt ya da seçenek numarası yaz, Enter gönderir",
    "asks.choiceHint": "Seçim menüsü: bir seçenek numarası yaz ({options}); tuş olarak basılır.",
    "asks.note.choice": "Bu bir seçim menüsü: bir seçenek numarası yaz ({detail}). Hiçbir şey gönderilmedi.",
    "asks.menuHint": "Numarasız menü: terminalde yanıtla (Git).",
    "asks.note.menu": "Bu menüde numara yok: terminalde yanıtla (Git). Hiçbir şey gönderilmedi.",
    "asks.note.pressed": "{detail} tuşuna basıldı; menü hâlâ açık. Terminalde onayla (Git).",
    "asks.note.check": "{detail} tuşuna basıldı, sonra ekran değişti. Terminale bak (Git).",
    "asks.note.changed": "Soru değişti; yeniden oku. Hiçbir şey gönderilmedi.",
    "asks.note.late": "Bir beklemeden sonra gönderildi; ekran bu arada değişmiş olabilir. Ajana bak.",
    "asks.send": "Gönder", "asks.go": "Git",
    "asks.note.demo": "Demo kipi: hiçbir şey gönderilmez.", "asks.note.notBlocked": "Artık beklemiyor; hiçbir şey gönderilmedi.",
    "asks.note.sending": "Gönderiliyor…", "asks.note.sent": "Gönderildi.", "asks.note.failed": "Gönderilemedi: {detail}",
    "asks.note.draft": "Giriş kutusunda gönderilmemiş metin var; terminalde gönder ya da sil (Git). Hiçbir şey gönderilmedi.", "asks.note.far": "Seçili bir seçenek görünmüyor, oradan ilerlenemez; terminalde seç (Git). Hiçbir şey gönderilmedi.",
    "floor.description": "Bölümler sütun: ilki ortada, diğerleri sağda ve solda; bir projeyi taşımak için kartını başka bir bölümün sütununa sürükle.",
    "org.waitingCount": "SENİ BEKLEYEN {n}",
    "org.need": "{space} · {role} ({who}) izin istiyor",
    "org.needLead": "Şef izin istiyor",
    "ops.diskValue": "disk %{value}",
    "org.generalWork": "genel işler",
    "org.serverRoom": "sunucu odası",
    "org.remote": "uzak",
    "save.noData": "rtk verisi yok",
    "save.ctxNoData": "context-mode verisi yok",
    "save.tokens": "{amount} token", "save.both": "{tokens} ve {bytes}", "save.kept": "{amount} bağlama girmedi.",
    "save.keptGaps": "{amount} bağlama girmedi, ama {n} ajanda kurulum eksik.",
    "save.how": "rtk komut çıktısını kısaltır, context-mode büyük çıktıyı dışarıda tutar. Birimleri farklı, toplanmaz.",
    "save.incomplete": "Eksik kurulum", "save.seeSkills": "Skillshare'de gör",
    "save.commandCount": "{count} komut", "save.callCount": "{count} çağrı", "save.unitCut": "token · çıktı {pct} kısaldı", "save.ctxKept": "üretilenin {pct} kadarı",
    "save.byDay": "Gün gün, son {n} gün", "save.noDailySeries": "Günlük seri yok", "save.noCommands": "Komut yok",
    "save.average": "ortalama", "save.today": "bugün", "save.date": "{d} {m}", "save.months": "Oca Şub Mar Nis May Haz Tem Ağu Eyl Eki Kas Ara",
    "setup.partial": "kısmi", "setup.none": "yok",
    "skills.syncing": "Eşitleniyor…",
    "skills.sync": "Eşitle",
    "skills.syncComplete": "Eşitleme tamam",
    "skills.targetsSynced": "Hedefler eşitlendi.",
    "skills.syncFailed": "Eşitleme başarısız",
    "skills.exitCode": "çıkış {code}",
    "skills.perAgent": "Hangi ajanda ne var", "skills.onlyMissing": "yalnız eksikler renkli", "skills.agent": "Ajan", "skills.noAgents": "Okunan ajan yok",
    "skills.contextCost": "Bağlam maliyeti",
    "skills.tokensPerSession": "oturum başına token", "skills.noContext": "Bağlam tahmini yok",
    "skills.library": "Kütüphane", "skills.noLibrary": "Kütüphane boş",
    "skills.today": "Bugün", "skills.noEvents": "Bugün olay yok", "skills.trash": "çöpte {count} beceri, {days} gün",
    "skills.newVersion": "Yeni sürüm", "skills.targets": "Hedefler", "skills.noTargets": "Henüz hedef yok.", "skills.notSynced": "eşit değil",
    "skills.syncedCount": "● {n} eşit", "skills.offCount": "● {n} eşit değil",
    "ops.noData": "Ops verisi yok", "ops.noMachines": "Henüz okunan makine yok.",
    "ops.upNoOutage": "{n} makine ayakta, son 24 saatte kesinti yok.",
    "ops.upOutage": "{n} makine ayakta, ama son 24 saatte kesinti oldu: {names}.",
    "ops.noThresholds": "Eşik aşımı yok.", "ops.alertCount": "{n} uyarı var, en önemlisi bu.",
    "ops.alert.machineUnreachable": "erişilemiyor", "ops.alert.diskThreshold": "disk dolmak üzere, %{value} (eşik %{threshold})", "ops.alert.memoryThreshold": "bellek dolmak üzere, %{value} (eşik %{threshold})",
    "ops.machines": "Makineler", "ops.machine": "Makine", "ops.memory": "Bellek", "ops.last24Hours": "Son 24 saat", "ops.agents": "Ajan",
    "ops.local": "yerel", "ops.sshConnected": "SSH · bağlı", "ops.sshClosed": "SSH · kapalı", "ops.unreachable": "erişilemiyor", "ops.uptime": "{time} açık",
    "ops.24hAgo": "24 sa önce", "ops.now": "şimdi", "ops.day.ok": "kesinti yok", "ops.day.warning": "uyarı", "ops.day.outage": "kesinti", "ops.day.gap": "ölçüm boşluğu var",
    "ops.nextJobs": "Sıradaki işler", "ops.next24Hours": "24 saat", "ops.noScheduledJobs": "Önümüzdeki 24 saatte zamanlanmış iş yok", "ops.jobsLoading": "Zamanlanmış işler henüz toplanmadı",
    "ops.inMinutes": "{n} dk sonra", "ops.inHours": "{n} sa sonra", "ops.everyMinutes": "{n} dakikada bir", "ops.everyHours": "{n} saatte bir",
    "ops.duty": "Nöbetteki ajanlar", "ops.noDutyAgents": "Nöbette ajan yok.",
    "common.cancel": "Vazgeç",
    "floor.today": "BUGÜN",
    "floor.workingCount": "{n} çalışıyor",
    "floor.blockedCount": "{n} bekliyor",
    "floor.doneIdleCount": "{done} bitti · {idle} boşta",
    "floor.claudeWeek": "Claude · hafta",
    "floor.codexWeek": "Codex · hafta",
    "floor.tokensTrimmed": "{amount} token kırpıldı",
    "floor.ratio": "oran {value}",
    "floor.meeting": "Toplantı",
    "ops.machineCount": "{n} makine",
    "nav.canvas": "CANVAS", "canvas.hireTitle": "Burada aç", "canvas.terminal": "Terminal", "canvas.goToTab": "Sekmeye git", "canvas.unreadable": "okunamadı",
    "canvas.waiting": "Seni bekliyor {n}", "canvas.size.s": "Kart: küçük", "canvas.size.m": "Kart: orta", "canvas.size.l": "Kart: büyük", "canvas.fit": "Sığdır", "canvas.tidy": "Düzenle", "canvas.sure": "Emin misin?", "canvas.demoText": "Örnek çıktı",
    "theme.light": "açık", "theme.dark": "koyu", "theme.system": "Mac'i izle", "theme.menu": "Temalar",
    "theme.toLight": "Açık temaya geç", "theme.toDark": "Koyu temaya geç",
    "theme.ice": "Buz", "theme.paper": "Kağıt", "theme.white": "Beyaz", "theme.night": "Gece", "theme.macchiato": "Macchiato", "theme.emerald": "Marka",
    "theme.failed": "Tema değişmedi", "theme.badSettings": "settings.json hatalı: önce onu düzelt",
    "floor.ship": "SHIP",
    "floor.it": "IT",
    "ops.days": "{n} {unit}",
    "ops.cpu": "CPU",
    "ops.disk": "Disk",

    "nav.projects": "PROJELER", "projects.title": "Projeler", "projects.lowest": "en zayıf köşe", "projects.scale": "her köşe 0-100, dışarı doğru iyi",
    "projects.axis.test": "Test", "projects.axis.speed": "Hız", "projects.axis.lasting": "Kalıcılık", "projects.axis.autonomy": "Özerklik", "projects.axis.budget": "Bütçe", "projects.axis.order": "Düzen",
    "projects.needs": "{name} ilgi istiyor: {n} köşesi zayıf.",
    "projects.othersWeak": "Diğer projelerde en çok {n} köşe zayıf.", "projects.othersFine": "Diğer projeler yolunda.",
    "projects.span": "Son 14 gün.", "projects.allFine": "Zayıf köşe yok, bütün projeler yolunda.", "projects.nothingYet": "Henüz ölçülen bir şey yok.",
    "projects.weak": "{n} köşe zayıf", "projects.partly": "6 köşenin {n} tanesi ölçüldü", "projects.fine": "yolunda", "projects.unread": "okunamadı", "projects.unreadLong": "Bu proje okunamadı ({why}).",
    "projects.weakest": "{name}: en zayıf yeri {axis}", "projects.noValue": "veri yok", "projects.noData": "veri yok: {why}", "projects.days": "{n} gün", "projects.ago": "{time} önce",
    "projects.ciGreen": "{n} CI koşusu, hepsi yeşil", "projects.ciRed": "{n} CI koşusu, {red} kırmızı",
    "projects.speed": "ilk commit'ten birleşmeye {time} (medyan)",
    "projects.fixed": "{n} birleşen iş, {fixed} tanesi hemen düzeltme istedi", "projects.noFix": "{n} birleşen iş, hiçbiri hemen düzeltme istemedi",
    "projects.waited": "seni beklediği pay {share} ({time})", "projects.budgetOk": "token harcaması kendi ortalamasını aşmıyor", "projects.budgetOver": "token harcaması kendi ortalamasının {x} katı",
    "projects.order.branches": "{n} eski dal", "projects.order.prs": "{n} PR 3 günden uzun süredir açık",
    "projects.order.unreleased": "{n} commit yayınlanmadı", "projects.order.dirty": "commit'lenmemiş değişiklik var", "projects.order.noPrs": "açık PR'lar okunamadı", "projects.clean": "temiz",
    "projects.why.missing": "gh kurulu değil", "projects.why.auth": "gh oturumu kapalı", "projects.why.offline": "GitHub'a ulaşılamadı", "projects.why.timeout": "okuma çok uzun sürdü", "projects.why.github": "GitHub yanıt vermedi", "projects.why.noGithub": "proje GitHub'da değil", "projects.why.git": "git okunamadı",
    "projects.none.ci": "14 günde biten CI koşusu yok", "projects.none.prs": "14 günde birleşen PR yok", "projects.kept": "GitHub'a ulaşılamadı; CI ve PR sayıları {time} önceden kalma.", "projects.none.mixed": "alanında birden çok proje var", "projects.none.waits": "ajanlar çalıştıkça dolacak", "projects.none.tokens": "önceki haftalardan token kaydı yok",
    "projects.shipped": "Haftada birleşen PR", "projects.eightWeeks": "son 8 hafta", "projects.lastWeek": "son 7 gün", "projects.weeksAgo": "{n} hafta önce", "projects.weekTick": "-{n} hf", "projects.average": "ortalama",
    "projects.others": "Diğer sayılar", "projects.twoWeeks": "son 14 gün", "projects.perPr": "Birleşen PR başına token", "projects.waitTotal": "Seni beklediği süre", "projects.waitLongest": "En uzun tek bekleme", "projects.release": "Son sürüm", "projects.noRelease": "henüz yok", "projects.unreleased": "Yayınlanmamış commit",
    "projects.loading": "Projeler okunuyor…", "projects.failed": "Projeler okunamadı: {why}", "projects.noProjects": "Bu bilgisayarda açık git projesi yok.", "projects.skipped": "{n} proje daha var, gösterilmiyor",
    "limits.title": "Limitler", "limits.how": "dolu kısım harcadığın · dik çizgi şu an olman gereken yer · çizgiyi geçtiyse hızlısın", "limits.period": "limit", "limits.hours": "{n} saat", "limits.week": "hafta", "limits.month": "ay",
    "limits.quietOff": "Sessiz saat: kapalı", "limits.quiet": "Sessiz saat: {from}–{to}", "limits.quietTip": "Çalışmadığın saatler tahminden çıkarılır",
    "limits.spent": "{name} bitti; sıfırlanma: {when}.", "limits.over": "{name} yetmeyecek: bu hızla {value}.", "limits.edge": "{name} ucu ucuna yeter: bu hızla {value}.", "limits.fine": "Bütün limitler yeter.", "limits.also": "Ayrıca sınırda: {names}.", "limits.fastest": "En hızlısı {name}, bu hızla {value}.", "limits.early": "Hız söylemek için henüz erken.",
    "limits.state.out": "bitti", "limits.state.over": "hızlı, gidişat {value}", "limits.state.edge": "sınırda, {value} ile biter", "limits.state.fine": "rahat, {value} ile biter", "limits.state.new": "yeni başladı", "limits.state.unused": "henüz kullanılmadı", "limits.resets": "sıfırlanma: {when}", "limits.unread": "Okunamadı: {names}",
    "limits.isOut": "bitti", "limits.runsOut": "{when} biter", "limits.justEnough": "ucu ucuna yeter", "limits.enough": "yeter", "limits.tooEarly": "söylemek için erken", "limits.starts": "Süresi ilk kullanımla başlar.", "limits.noWindow": "Bu limitin sıfırlanma zamanı bilinmiyor.",
    "limits.limit": "limit", "limits.now": "şimdi {value}", "limits.end": "sonda {value}", "limits.gone": "bitmiş olur",
    "credits.title": "Sıfırlama hakların", "credits.add": "+ Hak ekle", "credits.none": "Kayıtlı hak yok. Claude'un gösterdiğini sen ekle; Codex'inki kendiliğinden okunur.", "credits.noDate": "son günü yok", "credits.until": { one: "son gün {date} · {n} gün", other: "son gün {date} · {n} gün" }, "credits.own": "sen girdin", "credits.auto": "otomatik okundu", "credits.use": "Kullandım", "credits.count": { one: "{n} hak", other: "{n} hak" }, "credits.save": "Kaydet", "credits.cancel": "Vazgeç", "credits.soon": "Sıfırlama hakkın yanmak üzere",
    "credits.kind.session": "5 saat", "credits.kind.weekly": "hafta", "credits.kind.model": "model", "credits.kind.full": "tümü",
    "resets.title": "Sıfırlama geçmişi", "resets.span": "son 60 gün", "resets.none": "Henüz erken sıfırlama görülmedi.", "resets.early": "{names} erken sıfırlandı, {from} → {to}", "resets.used": { one: "{n} hak kullanıldı", other: "{n} hak kullanıldı" }, "resets.expired": { one: "{n} hakkın süresi doldu", other: "{n} hakkın süresi doldu" }, "resets.wasted": "kullanılmadı", "resets.by.me": "sen kullandın", "resets.by.all": "herkese", "resets.ask.me": "Ben yaptım", "resets.ask.all": "Herkese",
    "usage.burnNone": "Son saatte harcama yok.", "usage.perDay": "Gün gün harcama", "usage.token": "token", "usage.where": "Nereye gitti",
    "nav.today": "BUGÜN", "today.waiting": "{n} iş seni bekliyor, en eskisi {name} ({time}).", "today.onlyOrbit": "Orbit'te günü gelen {n} görev var.", "today.noAgents": "Seni bekleyen ajan yok; Orbit okunamadı.", "today.none": "Seni bekleyen iş yok.",
    "today.red": "CI kırmızı: {names}.", "today.green": "Bütün CI'lar yeşil ya da sürüyor.", "today.yours": "Seni bekleyenler", "today.oldest": "en eskisi üstte",
    "today.many": "{n} soru var, sekmede oku", "today.finished": "bitti, sonunda soru var", "today.blocked": "yanıt bekliyor", "asks.note.draftAgain": "Yazı kutusunda “{detail}” duruyor. Yalnız öneriyse göndermek için yeniden bas.", "today.write": "Yaz",
    "today.open": "Aç ↗", "today.late": "günü geçti", "today.dueToday": "bugün", "today.orbitAuth": "Orbit anahtarı kabul etmedi. Yeni bir salt okunur anahtar oluştur.",
    "today.orbitFailed": "Orbit okunamadı ({why}).", "today.pipeline": "Yayın hattı", "today.pipelineNote": "yalnız farklı olanlar renkli", "today.loading": "GitHub okunuyor…",
    "today.failed": "GitHub okunamadı ({why}).", "today.noRepos": "Açık projelerin hiçbiri GitHub'da değil.", "today.project": "Proje", "today.ready": "Hazır PR",
    "today.live": "Yayında", "today.unread": "okunamadı", "today.ci.ok": "yeşil", "today.ci.fail": "kırmızı",
    "today.ci.run": "sürüyor", "today.noRelease": "sürüm yok", "today.behind": "{n} commit geride", "today.current": "güncel",
    "today.runners": "Koşucular", "today.runner.idle": "boşta", "today.runner.busy": "çalışıyor", "today.runner.off": "kapalı",
    "today.queue": "{n} iş {time} sırada", "today.queueOff": "{n} iş {time} sırada, koşucu kapalı", "today.queueStuck": "{n} iş {time} sırada, boştaki koşucu almıyor", "today.since": "Dünden bugüne",
    "today.day": "son 24 saat", "today.merged": "Birleşen PR", "today.releases": "Kesilen sürüm", "today.waited": "Seni bekleme, bugün",
    "measured.now": "şimdi okundu", "measured.ago": "{time} önce", "measured.stale": "bayat, {time} önce", "facts.title": "Yedekler ve sertifikalar",
    "facts.backupOk": "son yedek işi hatasız bitti", "facts.ok": "sorunsuz", "facts.bad": "başarısız", "facts.days": "{n} gün kaldı",
  }
};
