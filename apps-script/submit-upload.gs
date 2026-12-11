/**
 * 강남 세무 OS · 고객 자료 올리기 (구글 Apps Script 웹 앱)
 * 고객 제출 화면(submit.html)에서 보낸 파일을 구글드라이브
 * "강남 세무 OS 제출자료 / 업체명 / 시즌 / 항목" 폴더에 저장한다.
 *
 * 설치(한 번만):
 * 1. script.google.com > 새 프로젝트 > 이 내용을 붙여넣고 저장
 * 2. (선택) 프로젝트 설정 > 스크립트 속성에 ROOT_FOLDER_ID = 저장할 드라이브 폴더 ID
 *    (없으면 내 드라이브에 "강남 세무 OS 제출자료" 폴더를 만들어 씀)
 * 3. 배포 > 새 배포 > 유형: 웹 앱 / 실행: 나 / 액세스 권한: 모든 사용자 > 배포 > 권한 허용
 * 4. 나온 웹 앱 URL(https://script.google.com/macros/s/.../exec)을
 *    강남 세무 OS > 설정 · 기준표 > '파일 올리기 주소'에 넣고 저장
 *
 * 안전장치: Firestore os_portal 에 실제로 있는 링크(64자리 문서 ID)와 그 링크의 항목으로만 저장한다.
 */
const PROJECT = 'taxclientmanager';
const ROOT_NAME = '강남 세무 OS 제출자료';
const MAX_BYTES = 25 * 1024 * 1024;

function doPost(e) {
  try {
    const p = JSON.parse(e.postData.contents);
    if (!/^[a-f0-9]{64}$/.test(p.doc || '')) return out({ ok: false, err: '링크가 올바르지 않아요' });
    const url = 'https://firestore.googleapis.com/v1/projects/' + PROJECT + '/databases/(default)/documents/os_portal/' + p.doc;
    const res = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) return out({ ok: false, err: '링크를 찾을 수 없어요' });
    const f = JSON.parse(res.getContentText()).fields || {};
    const str = x => (x && x.stringValue) || '';
    const items = ((f.items && f.items.arrayValue && f.items.arrayValue.values) || []).map(v => v.mapValue.fields);
    const it = items.find(x => str(x.k) === p.key);
    if (!it) return out({ ok: false, err: '요청 항목이 아니에요' });
    const bytes = Utilities.base64Decode(p.data || '');
    if (!bytes.length) return out({ ok: false, err: '빈 파일이에요' });
    if (bytes.length > MAX_BYTES) return out({ ok: false, err: '25MB가 넘어요' });
    // 묶음 링크(같은 대표의 여러 업체)는 항목마다 업체(cid·cn)가 붙어 있어 업체별 폴더에 나눠 저장
    const folder = folderPath([safe(str(it.cn) || str(f.name)) + ' (' + safe(str(it.cid) || str(f.cid)) + ')', safe(str(f.seasonName)), safe(str(it.l))]);
    const stamp = Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyyMMdd_HHmmss');
    const file = folder.createFile(Utilities.newBlob(bytes, p.mime || 'application/octet-stream', stamp + '_' + safe(p.name)));
    return out({ ok: true, id: file.getId(), name: file.getName() });
  } catch (err) {
    return out({ ok: false, err: String(err && err.message || err) });
  }
}

function root() {
  const id = PropertiesService.getScriptProperties().getProperty('ROOT_FOLDER_ID');
  if (id) return DriveApp.getFolderById(id);
  const it = DriveApp.getRootFolder().getFoldersByName(ROOT_NAME);
  return it.hasNext() ? it.next() : DriveApp.getRootFolder().createFolder(ROOT_NAME);
}
function folderPath(parts) {
  let cur = root();
  parts.forEach(n => { const it = cur.getFoldersByName(n); cur = it.hasNext() ? it.next() : cur.createFolder(n); });
  return cur;
}
function safe(s) { return String(s || '').replace(/[\\/:*?"<>|#%]/g, '_').trim().slice(0, 80) || '이름없음'; }
function out(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
