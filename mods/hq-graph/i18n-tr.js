// Turkish for hq-graph's menus, dialogs, header and toasts. The vendored code
// builds English text (git.js is tested on it), so this translates that text as
// drawn: exact strings first, then patterns for the ones carrying a name. Git's
// own messages and commit text are never in here and pass through unchanged.
// Git terms stay English as in HQ's design (commit, fetch, push, merge, reset…).
// No herdr import, so node tests it.

const EXACT = {
  // header, toolbar, columns
  "Demo mode: nothing is run or changed.": "Demo modu: hiçbir komut çalışmaz, hiçbir şey değişmez.",
  "Demo data: there is no diff to show.": "Demo verisi: gösterilecek fark yok.",
  "Back to repositories": "Depolara dön", "Switch repository": "Depo değiştir",
  "Fetch from remote": "Uzaktan fetch et", "Fetching…": "Fetch ediliyor…",
  "Fetch all repositories": "Tüm depoları fetch et", "Fetch all": "Tümünü fetch et",
  "Refresh repository data": "Depo verisini yenile", "Graph settings": "Grafik ayarları",
  "All branches": "Tüm dallar", "Current": "Yalnız bu dal", "Remotes": "Uzaklar",
  "Graph": "Grafik", "Description": "Açıklama", "Date": "Tarih", "Author": "Yazar", "Commit": "Commit",
  "Loading more commits…": "Daha fazla commit yükleniyor…",
  // details and diff
  "← Files": "← Dosyalar", "Loading diff…": "Fark yükleniyor…", "Uncommitted changes": "Commit'lenmemiş değişiklikler",
  "Open Changes": "Changes'ta aç", "Parents": "Ebeveynler", "Committer": "Commit'leyen", "none": "yok",
  "Loading…": "Yükleniyor…", "Loading files…": "Dosyalar yükleniyor…",
  "Binary or unreadable file": "İkili ya da okunamayan dosya", "Binary file changed": "İkili dosya değişti",
  "No text changes": "Metin değişikliği yok",
  // empty states
  "No folder": "Klasör yok", "Focus a terminal to see the history of the repository it's in.": "İçinde olduğu deponun geçmişini görmek için bir terminale odaklan.",
  "Not a git repository": "Git deposu değil", "No commits yet": "Henüz commit yok",
  "Make the first commit and it shows up here.": "İlk commit'i at, burada görünür.",
  "Can't read the history": "Geçmiş okunamıyor", "Loading history…": "Geçmiş yükleniyor…",
  // Manygit rows
  "fetch failed": "fetch başarısız", "no remote": "uzak yok", "upstream gone": "upstream yok", "not pushed": "push edilmedi",
  "error": "hata", "detached": "ayrık",
  // settings
  "Scan depth": "Tarama derinliği", "Show tags": "Etiketleri göster",
  // menus
  "Commit…": "Commit…", "Stash uncommitted changes…": "Değişiklikleri stash'le…",
  "Reset uncommitted changes…": "Commit'lenmemiş değişiklikleri sıfırla…", "Show in Changes panel": "Changes panelinde göster",
  "Checkout branch": "Dala geç", "Rename branch…": "Dalı yeniden adlandır…", "Delete branch…": "Dalı sil…",
  "Push branch…": "Dalı push et…", "Copy branch name": "Dal adını kopyala", "Checkout branch…": "Dala geç…",
  "Delete remote branch…": "Uzak dalı sil…", "Delete tag…": "Etiketi sil…", "Push tag…": "Etiketi push et…",
  "Copy tag name": "Etiket adını kopyala", "Add tag…": "Etiket ekle…", "Create branch…": "Dal oluştur…",
  "Checkout…": "Checkout…", "Cherry pick…": "Cherry-pick…", "Revert…": "Revert…",
  "Copy commit hash": "Commit hash'ini kopyala", "Copy commit subject": "Commit başlığını kopyala",
  "Copy full commit message": "Tüm commit mesajını kopyala", "Pull…": "Pull…", "Push…": "Push…",
  "Push and set upstream…": "Push et ve upstream ayarla…", "Fetch": "Fetch", "Copy path": "Yolu kopyala",
  "Working…": "Çalışıyor…", "Copied": "Kopyalandı", "Commit message copied": "Commit mesajı kopyalandı",
  "Couldn't copy commit message": "Commit mesajı kopyalanamadı",
  // dialogs
  "Esc": "Esc", "Cancel": "Vazgeç", "Checkout remote branch": "Uzak dala geç", "Local branch name": "Yerel dal adı",
  "Checkout": "Checkout", "Checkout commit": "Commit'e geç", "Create branch": "Dal oluştur", "Branch name": "Dal adı",
  "Check out the new branch": "Yeni dala geç", "Create": "Oluştur", "Add tag": "Etiket ekle", "Tag name": "Etiket adı",
  "Message (makes an annotated tag)": "Mesaj (açıklamalı etiket yapar)", "Rename branch": "Dalı yeniden adlandır",
  "New name": "Yeni ad", "Rename": "Yeniden adlandır", "Delete branch": "Dalı sil",
  "Force delete, even if it isn't merged": "Merge edilmemiş olsa da zorla sil", "Delete": "Sil",
  "Delete remote branch": "Uzak dalı sil", "Delete tag": "Etiketi sil", "Merge": "Merge",
  "Create a merge commit even if it could fast-forward": "Fast-forward olabilse de merge commit'i oluştur",
  "Rebase": "Rebase", "Cherry pick": "Cherry-pick", "Revert": "Revert", "Reset": "Reset", "Mode": "Kip",
  "Soft": "Soft", "Mixed": "Mixed", "Hard": "Hard", "Keep every change, staged": "Tüm değişiklikler kalır, stage'li",
  "Keep every change, unstaged": "Tüm değişiklikler kalır, stage'siz", "Discard every change": "Tüm değişiklikleri at",
  "Push branch": "Dalı push et", "Remote": "Uzak", "Set as upstream": "Upstream olarak ayarla", "Push": "Push",
  "Push tag": "Etiketi push et",
  "You're on a detached HEAD: the commit belongs to no branch until you create one.": "Ayrık HEAD'desin: bir dal oluşturana kadar commit hiçbir dala ait olmaz.",
  "Message": "Mesaj", "Stage every change first (untracked too)": "Önce tüm değişiklikleri stage'le (izlenmeyenler de)",
  "Pull": "Pull", "Stash uncommitted changes": "Commit'lenmemiş değişiklikleri stash'le",
  "Include untracked files": "İzlenmeyen dosyaları da kat", "Stash": "Stash'le",
  "Reset uncommitted changes": "Commit'lenmemiş değişiklikleri sıfırla", "Reset the working tree to HEAD.": "Çalışma ağacını HEAD'e sıfırla.",
  "Unstage everything, keep the changes": "Hepsini stage'den çıkar, değişiklikler kalsın",
  "Discard every change to tracked files": "İzlenen dosyalardaki tüm değişiklikleri at",
  // toasts
  "Couldn't do that": "Bu yapılamadı", "Git didn't run": "Git çalışmadı", "Committed": "Commit edildi",
  "Stashed uncommitted changes": "Değişiklikler stash'lendi", "Fetched": "Fetch edildi", "Done": "Tamam",
  "The failed ones show git's error on their row.": "Başarısız olanların satırında git'in hatası görünür.",
};

// "branch fix", "remote branch origin/fix", "commit 1a2b3c4d": what a merge or rebase names.
const what = (s) => s.replace(/^remote branch (\S+)$/, "uzak $1 dalı").replace(/^branch (\S+)$/, "$1 dalı").replace(/^commit (\S+)$/, "$1 commit'i");
const MERGE_NOTE = " It's a merge commit: its changes against its first parent are used.";
const note = (rest) => (rest === MERGE_NOTE ? " Bu bir merge commit'i: ilk ebeveynine göre değişiklikleri kullanılır." : rest);
const folder = (s) => (s === "This folder" ? "Bu klasör" : s);

// First match wins: the more specific pattern comes first.
const PATTERNS = [
  // header and list
  [/^detached at (\S+)$/, "ayrık: $1"],
  [/^(\d+) repos?$/, "$1 depo"],
  [/^Fetching (\d+)\/(\d+)…$/, "Fetch ediliyor $1/$2…"],
  [/^Load (\d+) more commits$/, "$1 commit daha yükle"],
  [/^Uncommitted changes \((\d+)\)$/, "Commit'lenmemiş değişiklikler ($1)"],
  [/^Commit ([0-9a-f]{8})$/, "Commit $1"],
  [/^(\d+) files?$/, "$1 dosya"],
  [/^and (\d+) more$/, "ve $1 tane daha"],
  [/^Can't show this diff: ([\s\S]*)$/, "Bu fark gösterilemiyor: $1"],
  [/^([\s\S]+) isn't a repository, and is too big to search for them\. Focus a terminal in a repository, or in a folder that holds some\.$/,
    (_m, w) => `${folder(w)} bir depo değil ve içinde depo aranamayacak kadar büyük. Bir depodaki ya da depo barındıran bir klasördeki terminale odaklan.`],
  [/^([\s\S]+) isn't inside a git repository, and holds none within (\d+) levels?\. Focus a terminal in one, or search deeper in settings\.$/,
    (_m, w, n) => `${folder(w)} bir git deposunun içinde değil ve ${n} seviye içinde de depo barındırmıyor. Bir depodaki terminale odaklan ya da ayarlardan daha derin ara.`],
  [/^([\s\S]+) isn't a git repository any more\.$/, "$1 artık bir git deposu değil."],
  [/^Fetched (\d+) of (\d+) repositor(?:y|ies)$/, "$2 depodan $1 tanesi fetch edildi"],
  [/^Fetched (\d+) repositor(?:y|ies)$/, "$1 depo fetch edildi"],
  // menus
  [/^Merge into (\S+)…$/, "$1 dalına merge et…"],
  [/^Rebase (\S+) on this branch…$/, "$1 dalını bu dalın üstüne rebase et…"],
  [/^Rebase (\S+) on this commit…$/, "$1 dalını bu commit'in üstüne rebase et…"],
  [/^Reset (\S+) to this commit…$/, "$1 dalını bu commit'e reset et…"],
  [/^Checkout (\S+)$/, "$1 dalına geç"],
  [/^New (.+) tab$/, "Yeni $1 sekmesi"],
  [/^Open on (\S+)$/, "$1 üzerinde aç"],
  // dialogs
  [/^Create a local branch that tracks (\S+), and check it out\.$/, "$1 dalını izleyen yerel bir dal oluştur ve ona geç."],
  [/^Check out commit (\S+)\? You'll be on a detached HEAD: new commits belong to no branch until you create one\.$/,
    "$1 commit'ine geçilsin mi? Ayrık HEAD'de olursun: bir dal oluşturana kadar yeni commit'ler hiçbir dala ait olmaz."],
  [/^At commit (\S+)\.$/, "$1 commit'inde."],
  [/^Rename (\S+)\.$/, "Yeniden adlandırılacak dal: $1."],
  [/^Delete the local branch (\S+)\?$/, "Yerel $1 dalı silinsin mi?"],
  [/^Delete (\S+) on (\S+)\? This changes the remote for everyone who uses it\.$/, "$2 üzerindeki $1 dalı silinsin mi? Bu, uzağı kullanan herkes için değişir."],
  [/^Delete the local tag (\S+)\?$/, "Yerel $1 etiketi silinsin mi?"],
  [/^Merge (.+) into (\S+)\?$/, (_m, w, cur) => `${what(w)}, ${cur} dalına merge edilsin mi?`],
  [/^Rebase (\S+) on (.+)\?$/, (_m, cur, w) => `${cur} dalı ${what(w).replace(/dalı$/, "dalının").replace(/commit'i$/, "commit'inin")} üstüne rebase edilsin mi?`],
  [/^Apply commit (\S+) on top of (\S+)\?([\s\S]*)$/, (_m, c, cur, rest) => `${c} commit'i ${cur} dalının üstüne uygulansın mı?${note(rest)}`],
  [/^Add a commit to (\S+) that undoes (\S+)\?([\s\S]*)$/, (_m, cur, c, rest) => `${cur} dalına ${c} commit'ini geri alan bir commit eklensin mi?${note(rest)}`],
  [/^Move (\S+) to commit (\S+)\.$/, "$1 dalı $2 commit'ine taşınır."],
  [/^Push the tag (\S+)\.$/, "$1 etiketi push edilir."],
  [/^Push (\S+)\.$/, "$1 dalı push edilir."],
  [/^Commit to (\S+)\.$/, "$1 dalına commit."],
  [/^Fast-forward (\S+) to (\S+)\? A pull that can't fast-forward changes nothing\.$/,
    "$1 dalı $2 üzerine fast-forward edilsin mi? Fast-forward olamayan pull hiçbir şeyi değiştirmez."],
  // validation (the field's label is translated too)
  [/^(.+) is empty\.$/, (_m, label) => `${translate(label, "tr")} boş.`],
  [/^(.+) can't start with "-" or contain spaces\.$/, (_m, label) => `${translate(label, "tr")} "-" ile başlayamaz ve boşluk içeremez.`],
  [/^Pick a (.+)\.$/, (_m, label) => `Bir ${translate(label[0].toUpperCase() + label.slice(1), "tr").toLocaleLowerCase("tr")} seç.`],
  // toasts
  [/^Checked out (\S+), tracking (\S+)$/, "Geçildi: $1 ($2 izleniyor)"],
  [/^Checked out (\S+)$/, "Geçildi: $1"],
  [/^Created branch (\S+)$/, "Dal oluşturuldu: $1"],
  [/^Tagged (\S+) as (\S+)$/, "Etiketlendi: $1 → $2"],
  [/^Renamed (\S+) to (\S+)$/, "Yeniden adlandırıldı: $1 → $2"],
  [/^Deleted branch (\S+)$/, "Dal silindi: $1"],
  [/^Deleted tag (\S+)$/, "Etiket silindi: $1"],
  [/^Deleted (\S+)$/, "Silindi: $1"],
  [/^Merged (.+)$/, (_m, w) => `Merge edildi: ${what(w)}`],
  [/^Rebased on (.+)$/, (_m, w) => `Rebase edildi: ${what(w)}`],
  [/^Cherry-picked (\S+)$/, "Cherry-pick edildi: $1"],
  [/^Reverted (\S+)$/, "Revert edildi: $1"],
  [/^Reset uncommitted changes \((\w+)\)$/, "Değişiklikler sıfırlandı ($1)"],
  [/^Reset to (\S+) \((\w+)\)$/, "Reset edildi: $1 ($2)"],
  [/^Pushed tag (\S+) to (\S+)$/, "Etiket push edildi: $1 → $2"],
  [/^Pushed (\S+) to (\S+)$/, "Push edildi: $1 → $2"],
  [/^Pulled (\S+)$/, "Pull edildi: $1"],
];

// The text in `lang`; English (and anything not in the table) comes back as is.
export function translate(en, lang) {
  if (lang !== "tr" || typeof en !== "string" || !en) return en;
  if (own(en)) return EXACT[en];
  for (const [re, out] of PATTERNS) if (re.test(en)) return en.replace(re, out);
  return en;
}

const own = (en) => Object.prototype.hasOwnProperty.call(EXACT, en);
// Whether the table knows the text (tests use it to find untranslated strings).
export const known = (en) => own(en) || PATTERNS.some(([re]) => re.test(en));
