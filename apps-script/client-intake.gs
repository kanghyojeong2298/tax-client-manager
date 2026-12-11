/**
 * 고객관리시스템 · 경영지원비서 고객등록 요청함 (구글 Apps Script 웹 앱)
 *
 * 경영지원비서(Claude 앱)가 구글시트 「비서 기록」의 '고객등록' 탭에 등록 요청을 한 줄씩 남기면,
 * 고객관리시스템(index.html)이 이 웹 앱으로 대기 중인 요청을 읽고, 업체를 등록한 뒤 '등록완료'로 표시한다.
 *
 * 설치(한 번만):
 * 1. script.google.com > 새 프로젝트 > 이 내용을 붙여넣고 저장
 *    ('고객등록' 탭이 있는 시트를 편집할 수 있는 구글 계정으로 만들 것)
 * 2. 배포 > 새 배포 > 유형: 웹 앱 / 실행: 나 / 액세스 권한: 모든 사용자 > 배포 > 권한 허용
 * 3. 나온 웹 앱 URL(https://script.google.com/macros/s/.../exec)을
 *    고객관리시스템 > [경영지원비서 요청] > 설정 > '요청함 주소'에 넣고 저장
 *
 * 안전장치: 고객관리시스템에 로그인한 직원의 로그인 토큰을 확인하고,
 * Firestore config/allowedEmails 의 허용 메일에 있는 사람만 읽고 처리할 수 있다. (비밀키 없음)
 */
const SHEET_ID = '1lZViT9f-qtW2_yc4bPmd2uiOcRzTk4L8prvPH3Kf0oI';
const TAB = '고객등록';
const PROJECT = 'taxclientmanager';
const WEB_API_KEY = 'AIzaSyCPdxdTLXqhZu_znLD34UomAhUhq98mE90'; // index.html 과 같은 공개 웹 키
const KEYS = ['id', 'at', 'by', 'name', 'owner', 'birth', 'phone', 'bizNo', 'entity', 'biz', 'ecom', 'type', 'manager', 'fee', 'adjFee',
  'startMonth', 'contractDate', 'origin', 'originOffice', 'source', 'firstConsultant', 'finalConsultant', 'email', 'notes',
  'status', 'clientId', 'doneBy', 'doneAt'];
const COL = k => KEYS.indexOf(k) + 1;

function doGet() {
  return out({ ok: true, app: '경영지원비서 고객등록 요청함' });
}

function doPost(e) {
  try {
    const p = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const email = staff(p.token);
    if (p.action === 'list') return out({ ok: true, me: email, items: rows().filter(r => !r.status || r.status === '대기' || r.status === '보류') });
    if (p.action === 'done' || p.action === 'reject' || p.action === 'hold') return out(mark(p, email));
    return out({ ok: false, err: '알 수 없는 요청이에요' });
  } catch (err) {
    return out({ ok: false, err: String(err && err.message || err) });
  }
}

/* 고객관리시스템 로그인 토큰 → 허용된 직원 메일 */
function staff(token) {
  if (!token) throw new Error('로그인 정보가 없어요. 고객관리시스템에 다시 로그인해 주세요');
  const cache = CacheService.getScriptCache();
  const ck = 't' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, token)).slice(0, 40);
  const hit = cache.get(ck);
  if (hit) return hit;
  const lr = UrlFetchApp.fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + WEB_API_KEY, {
    method: 'post', contentType: 'application/json', payload: JSON.stringify({ idToken: token }), muteHttpExceptions: true });
  if (lr.getResponseCode() !== 200) throw new Error('로그인이 만료됐어요. 고객관리시스템을 새로고침해 주세요');
  const u = (JSON.parse(lr.getContentText()).users || [])[0] || {};
  const email = String(u.email || '').toLowerCase();
  if (!email) throw new Error('로그인 메일을 확인하지 못했어요');
  const ar = UrlFetchApp.fetch('https://firestore.googleapis.com/v1/projects/' + PROJECT + '/databases/(default)/documents/config/allowedEmails', {
    headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true });
  if (ar.getResponseCode() !== 200) throw new Error('직원 목록을 확인하지 못했어요');
  const f = JSON.parse(ar.getContentText()).fields || {};
  const list = ((f.emails && f.emails.arrayValue && f.emails.arrayValue.values) || []).map(v => String(v.stringValue || '').toLowerCase());
  if (list.indexOf(email) < 0) throw new Error('허용된 직원 계정이 아니에요');
  cache.put(ck, email, 300);
  return email;
}

function sheet() {
  const sh = SpreadsheetApp.openById(SHEET_ID).getSheetByName(TAB);
  if (!sh) throw new Error("시트에 '" + TAB + "' 탭이 없어요");
  return sh;
}

function cellText(v, k) {
  if (v instanceof Date) {
    const fmt = k === 'at' || k === 'doneAt' ? 'yyyy-MM-dd HH:mm' : k === 'startMonth' ? 'yyyy-MM' : 'yyyy-MM-dd';
    return Utilities.formatDate(v, 'Asia/Seoul', fmt);
  }
  return String(v == null ? '' : v).trim();
}

function rows() {
  const sh = sheet(), n = sh.getLastRow();
  if (n < 2) return [];
  return sh.getRange(2, 1, n - 1, KEYS.length).getValues().map((r, i) => {
    const o = { row: i + 2 };
    KEYS.forEach((k, j) => { o[k] = cellText(r[j], k) });
    return o;
  }).filter(o => o.id && o.name);
}

function mark(p, email) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const r = rows().find(x => x.id === String(p.id || ''));
    if (!r) return { ok: false, err: '요청을 찾을 수 없어요 (이미 지워졌을 수 있어요)' };
    if (r.status === '등록완료') return { ok: false, err: '이미 ' + (r.clientId || '') + ' 로 등록된 요청이에요', clientId: r.clientId };
    const sh = sheet(), now = Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd HH:mm');
    const status = p.action === 'done' ? '등록완료' : p.action === 'reject' ? '반려' : '보류';
    sh.getRange(r.row, COL('status')).setValue(status);
    sh.getRange(r.row, COL('clientId')).setValue(p.action === 'done' ? String(p.clientId || '') : '');
    sh.getRange(r.row, COL('doneBy')).setValue(email);
    sh.getRange(r.row, COL('doneAt')).setValue("'" + now);
    if (p.memo) sh.getRange(r.row, COL('notes')).setValue((r.notes ? r.notes + '\n' : '') + '[' + status + '] ' + String(p.memo).slice(0, 300));
    return { ok: true, status: status };
  } finally {
    lock.releaseLock();
  }
}

function out(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
