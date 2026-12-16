// The Issues panel's and dialog's own text, English and Turkish, as HQ's i18n
// tables are: a key, and {name} for what is filled in. GitHub's data (titles,
// labels, gh's error messages) is never in here. No herdr import, so node tests it.

export const EN = {
  // panel
  "issues": "Issues", "filter": "Filter issues", "sortBy": "Sort by",
  "sort.newest": "Newest", "sort.oldest": "Oldest", "sort.updated": "Recently updated",
  "sort.stale": "Least recently updated", "sort.comments": "Most commented",
  "sortShort.newest": "Newest", "sortShort.oldest": "Oldest", "sortShort.updated": "Recently",
  "sortShort.stale": "Least recently", "sortShort.comments": "Most commented",
  "copy.link": "Copy link", "copy.ref": "Copy reference", "copy.number": "Copy number", "copy.title": "Copy number and title",
  "copied": "Copied",
  "loadingIssues": "Loading issues…", "noMatch": "No issues match",
  "noOpenMine": "No open issues assigned to you", "noClosedMine": "No closed issues assigned to you",
  "noOpen": "No open issues", "noClosed": "No closed issues",
  "lookingRepo": "Looking for a repository…", "noRepo": "No repository yet",
  "noRepoHint": "Focus a terminal inside a GitHub repository and its issues show up here.",
  "syncing": "Syncing", "refresh": "Refresh",
  "open": "Open", "closed": "Closed", "openCount": "Open {n}", "closedCount": "Closed {n}", "all": "All", "mine": "Mine",
  "inTerminal": "In this terminal", "openIssues": "Open issues", "closedIssues": "Closed issues",
  "openMine": "Open issues assigned to you", "closedMine": "Closed issues assigned to you",
  // dialog: times
  "ago.now": "just now", "ago.m": "{n}m ago", "ago.h": "{n}h ago", "ago.d": "{n}d ago",
  "ago.date": "on {month} {day}", "ago.dateYear": "on {month} {day}, {year}",
  "month.0": "Jan", "month.1": "Feb", "month.2": "Mar", "month.3": "Apr", "month.4": "May", "month.5": "Jun",
  "month.6": "Jul", "month.7": "Aug", "month.8": "Sep", "month.9": "Oct", "month.10": "Nov", "month.11": "Dec",
  // dialog: people and cards
  "role.OWNER": "Owner", "role.MEMBER": "Member", "role.COLLABORATOR": "Collaborator", "role.CONTRIBUTOR": "Contributor",
  "bot": "bot", "author": "Author", "opened": "opened {ago}", "noDescription": "No description provided.",
  "imageFailed": "Image could not be loaded", "imageFailedAlt": "Image could not be loaded: {alt}", "imageLoading": "Loading image…",
  // dialog: timeline events
  "ev.added": "added", "ev.and": "and", "ev.removed": "removed", "ev.label": "label", "ev.labels": "labels",
  "ev.selfAssigned": "self-assigned this", "ev.selfUnassigned": "removed their assignment",
  "ev.assigned": "assigned", "ev.unassigned": "unassigned",
  "ev.closedDone": "closed this as completed", "ev.closedSkipped": "closed this as not planned", "ev.reopened": "reopened this",
  "ev.renamed": "changed the title", "ev.milestoneAdded": "added this to the", "ev.milestoneRemoved": "removed this from the",
  "ev.milestone": "milestone", "ev.mentioned": "mentioned this", "ev.commit": "added a commit that references this issue",
  // dialog: composer
  "busy.comment": "Commenting", "busy.close": "Closing", "busy.reopen": "Reopening", "busy.labels": "Saving labels",
  "busy.assign": "Assigning", "busy.unassign": "Unassigning", "busy.refresh": "Refreshing",
  "replyPlaceholder": "Use Markdown to format your comment", "addComment": "Add a comment", "write": "Write", "preview": "Preview",
  "nothingToPreview": "Nothing to preview", "markdownHint": "Markdown is supported · Ctrl+Enter comments",
  "closeWithComment": "Close with comment", "closeIssue": "Close issue", "reopenWithComment": "Reopen with comment",
  "reopenIssue": "Reopen issue", "comment": "Comment",
  "closeDone": "Close as completed", "closeDoneNote": "Done, closed, fixed, resolved",
  "closeSkipped": "Close as not planned", "closeSkippedNote": "Won't fix, can't repro, stale",
  // dialog: sidebar
  "assignees": "Assignees", "labels": "Labels", "milestone": "Milestone", "development": "Development", "participants": "Participants",
  "noOne": "No one ·", "assignMe": "Assign yourself", "unassignMe": "Unassign me", "loadingLabels": "Loading labels…",
  "noLabels": "No labels", "done": "Done", "edit": "Edit", "noMilestone": "No milestone", "noDevelopment": "No branches or pull requests",
  // dialog: header
  "back": "Back", "pullOf": "{repo} · pull request", "copy": "Copy", "openOnGithub": "Open on GitHub",
  "loadingIssue": "Loading #{n}…", "merged": "Merged", "pullRequest": "Pull request",
};

// Git and GitHub terms stay English as in HQ's design (issue, pull request, commit, Markdown).
export const TR = {
  "issues": "Issue'lar", "filter": "Issue'ları süz", "sortBy": "Sıralama",
  "sort.newest": "En yeni", "sort.oldest": "En eski", "sort.updated": "Son güncellenen",
  "sort.stale": "En uzun süredir güncellenmeyen", "sort.comments": "En çok yorumlanan",
  "sortShort.newest": "En yeni", "sortShort.oldest": "En eski", "sortShort.updated": "Son güncellenen",
  "sortShort.stale": "Eski güncellenen", "sortShort.comments": "En çok yorumlanan",
  "copy.link": "Bağlantıyı kopyala", "copy.ref": "Referansı kopyala", "copy.number": "Numarayı kopyala", "copy.title": "Numara ve başlığı kopyala",
  "copied": "Kopyalandı",
  "loadingIssues": "Issue'lar yükleniyor…", "noMatch": "Eşleşen issue yok",
  "noOpenMine": "Sana atanmış açık issue yok", "noClosedMine": "Sana atanmış kapalı issue yok",
  "noOpen": "Açık issue yok", "noClosed": "Kapalı issue yok",
  "lookingRepo": "Depo aranıyor…", "noRepo": "Henüz depo yok",
  "noRepoHint": "Bir GitHub deposundaki terminale odaklan, issue'ları burada görünür.",
  "syncing": "Eşitleniyor", "refresh": "Yenile",
  "open": "Açık", "closed": "Kapalı", "openCount": "Açık {n}", "closedCount": "Kapalı {n}", "all": "Tümü", "mine": "Benim",
  "inTerminal": "Bu terminalde", "openIssues": "Açık issue'lar", "closedIssues": "Kapalı issue'lar",
  "openMine": "Sana atanmış açık issue'lar", "closedMine": "Sana atanmış kapalı issue'lar",
  "ago.now": "az önce", "ago.m": "{n} dk önce", "ago.h": "{n} sa önce", "ago.d": "{n} gün önce",
  "ago.date": "{day} {month}", "ago.dateYear": "{day} {month} {year}",
  "month.0": "Oca", "month.1": "Şub", "month.2": "Mar", "month.3": "Nis", "month.4": "May", "month.5": "Haz",
  "month.6": "Tem", "month.7": "Ağu", "month.8": "Eyl", "month.9": "Eki", "month.10": "Kas", "month.11": "Ara",
  "role.OWNER": "Sahip", "role.MEMBER": "Üye", "role.COLLABORATOR": "Katkıcı", "role.CONTRIBUTOR": "Katkıda bulunan",
  "bot": "bot", "author": "Yazar", "opened": "{ago} açtı", "noDescription": "Açıklama yok.",
  "imageFailed": "Görsel yüklenemedi", "imageFailedAlt": "Görsel yüklenemedi: {alt}", "imageLoading": "Görsel yükleniyor…",
  "ev.added": "ekledi:", "ev.and": "ve", "ev.removed": "kaldırdı:", "ev.label": "etiketi", "ev.labels": "etiketleri",
  "ev.selfAssigned": "kendini atadı", "ev.selfUnassigned": "atamasını kaldırdı",
  "ev.assigned": "atadı:", "ev.unassigned": "atamayı kaldırdı:",
  "ev.closedDone": "tamamlandı olarak kapattı", "ev.closedSkipped": "planlanmadı olarak kapattı", "ev.reopened": "yeniden açtı",
  "ev.renamed": "başlığı değiştirdi:", "ev.milestoneAdded": "bunu şu kilometre taşına ekledi:", "ev.milestoneRemoved": "bunu şu kilometre taşından çıkardı:",
  "ev.milestone": "", "ev.mentioned": "bundan bahsetti", "ev.commit": "bu issue'ya atıf yapan bir commit ekledi",
  "busy.comment": "Yorum gönderiliyor", "busy.close": "Kapatılıyor", "busy.reopen": "Yeniden açılıyor", "busy.labels": "Etiketler kaydediliyor",
  "busy.assign": "Atanıyor", "busy.unassign": "Atama kaldırılıyor", "busy.refresh": "Yenileniyor",
  "replyPlaceholder": "Yorumunu Markdown ile biçimlendirebilirsin", "addComment": "Yorum ekle", "write": "Yaz", "preview": "Önizleme",
  "nothingToPreview": "Önizlenecek bir şey yok", "markdownHint": "Markdown desteklenir · Ctrl+Enter yorum gönderir",
  "closeWithComment": "Yorumla kapat", "closeIssue": "Issue'yu kapat", "reopenWithComment": "Yorumla yeniden aç",
  "reopenIssue": "Issue'yu yeniden aç", "comment": "Yorum yap",
  "closeDone": "Tamamlandı olarak kapat", "closeDoneNote": "Bitti, kapandı, düzeldi, çözüldü",
  "closeSkipped": "Planlanmadı olarak kapat", "closeSkippedNote": "Düzeltilmeyecek, tekrarlanamıyor, eskidi",
  "assignees": "Atananlar", "labels": "Etiketler", "milestone": "Kilometre taşı", "development": "Geliştirme", "participants": "Katılımcılar",
  "noOne": "Kimse ·", "assignMe": "Kendini ata", "unassignMe": "Atamamı kaldır", "loadingLabels": "Etiketler yükleniyor…",
  "noLabels": "Etiket yok", "done": "Tamam", "edit": "Düzenle", "noMilestone": "Kilometre taşı yok", "noDevelopment": "Dal ya da pull request yok",
  "back": "Geri", "pullOf": "{repo} · pull request", "copy": "Kopyala", "openOnGithub": "GitHub'da aç",
  "loadingIssue": "#{n} yükleniyor…", "merged": "Merge edildi", "pullRequest": "Pull request",
};

const TABLES = { en: EN, tr: TR };

// The text for `key` in `lang` (English when the language or key is missing), with {name} filled in.
export function translate(key, lang, params = {}) {
  const table = TABLES[lang] ?? EN;
  const text = Object.prototype.hasOwnProperty.call(table, key) ? table[key] : EN[key] ?? key;
  return text.replace(/\{(\w+)\}/g, (m, name) => (name in params ? String(params[name]) : m));
}
