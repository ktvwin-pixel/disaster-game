/**
 * 안전거리 지키기 · 체험 기록 서버 (Google Apps Script)
 *
 * 하는 일
 *  - 체험 코드 등록: 이메일·운전경력·차량 소유·소유 차종·성별을 '가입자' 탭에 저장 (같은 코드면 덮어씀)
 *  - 게임 한 판이 끝날 때마다 '주행기록' 탭에 한 줄 추가 (이메일 없이 코드만)
 *  - 만족도·의견을 '만족도' 탭에 한 줄 추가 (이메일 없이 코드만)
 *  - 내 등록 삭제: 이메일과 코드가 맞으면 그 코드의 가입자·주행·만족도 줄을 모두 비움
 *
 * 설치 (처음 한 번)
 *  1. 구글 드라이브의 'KCL 안전거리 게임 체험자 데이터' 시트를 열고 확장 프로그램 > Apps Script
 *  2. 이 파일 내용을 Code.gs 에 붙여 넣고 저장
 *  3. 함수 목록에서 setup 을 골라 실행 → 권한 허용
 *  4. 배포 > 새 배포 > 유형: 웹 앱 / 실행: 나 / 액세스 권한: 모든 사용자 > 배포
 *  5. 나온 웹 앱 주소(https://script.google.com/macros/s/.../exec)를 safe-distance/index.html 의 API_URL 에 넣기
 * 고친 뒤에는: 배포 > 배포 관리 > 수정(연필) > 버전: 새 버전 > 배포 (주소는 그대로)
 */

// ===== 설정 =====
const APP_NAME = '안전거리 지키기';
const APP_URL = 'https://ktvwin-pixel.github.io/disaster-game/safe-distance/';
const SEND_MAIL = true;          // 등록하면 코드를 이메일로도 보내 줌
const CONSENT = 'v1';
const TZ = 'Asia/Seoul';

const T_REG = '가입자', T_RUN = '주행기록', T_FB = '만족도';
const H_REG = ['코드','등록일시','이메일','운전경력(년)','차량 소유','소유 차종','성별','동의 버전','상태'];
const H_RUN = ['코드','일시','단계','차량(게임 선택)','차체 유형','총중량(kg)','노면','시작 속도(km/h)','앞유리 눈금 모드','등급','점수','녹색 비율','노랑 비율','빨강 비율','파랑 비율','빨강 시간(초)','평균 반응(초)','최소 거리(m)','추돌(1=예)','운전 성향','여유 배율','처방 칸(맑은 날)'];
const H_FB = ['코드','일시','단계','등급','만족도(1~5)','추천 의향(0~10)','도움된 점','의견'];
const OWN = ['예','아니오'], TYPES = ['세단','SUV','화물','대형트럭','버스'], GENDERS = ['남성','여성','응답 안 함'];
const GRADES = ['A','B','C','D','F'];
const B32 = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

// ===== 처음 한 번 실행 =====
function setup() {
  sheet_(T_REG, H_REG); sheet_(T_RUN, H_RUN); sheet_(T_FB, H_FB);
  SpreadsheetApp.getActiveSpreadsheet().setSpreadsheetTimeZone(TZ);
  if (SEND_MAIL) MailApp.getRemainingDailyQuota();
  Logger.log('준비 끝. 이제 배포 > 새 배포 > 웹 앱으로 배포하세요.');
}

// ===== 요청 받기 =====
function doGet() { return out_({ok:true, msg: APP_NAME + ' 서버가 작동 중이에요.'}); }

function doPost(e) {
  let q;
  try { q = JSON.parse(e.postData.contents); } catch (err) { return out_({ok:false, err:'BAD_REQUEST'}); }
  const code = codeOk_(q.code);
  if (!code) return out_({ok:false, err:'CODE'});
  // 같은 코드로 너무 잦은 요청 막기 (1초)
  const cache = CacheService.getScriptCache(), ck = 'q_' + code + '_' + q.action;
  if (cache.get(ck)) return out_({ok:false, err:'WAIT'});
  cache.put(ck, '1', 1);
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return out_({ok:false, err:'BUSY'});
  try {
    switch (q.action) {
      case 'register': return out_(register_(code, q));
      case 'run':      return out_(run_(code, q));
      case 'fb':       return out_(fb_(code, q));
      case 'withdraw': return out_(withdraw_(code, q));
      default:         return out_({ok:false, err:'UNKNOWN'});
    }
  } catch (err) {
    console.error(err);
    return out_({ok:false, err:'SERVER'});
  } finally { lock.releaseLock(); }
}

// ===== 등록 =====
function register_(code, q) {
  const email = normEmail_(q.email);
  if (!email) return {ok:false, err:'EMAIL'};
  if (q.consent !== CONSENT) return {ok:false, err:'AGREE'};
  const exp = Math.round(Number(q.exp));
  if (!(exp >= 0 && exp <= 70)) return {ok:false, err:'EXP'};
  const own = pick_(q.own, OWN), gender = pick_(q.gender, GENDERS);
  const type = own === '예' ? pick_(q.type, TYPES) : '미소유';
  if (!own || !gender || !type) return {ok:false, err:'INPUT'};
  if (codeOf_(email) !== code) return {ok:false, err:'CODE'};   // 코드는 이메일로 계산되므로 둘이 맞아야 함

  const sh = sheet_(T_REG, H_REG), row = findRow_(sh, code), now = now_();
  const vals = [code, now, email, exp, own, type, gender, CONSENT, '활성'].map(safe_);
  let fresh = true;
  if (row) { const old = sh.getRange(row, 1, 1, 9).getValues()[0]; if (old[1]) vals[1] = old[1]; fresh = old[8] !== '활성'; sh.getRange(row, 1, 1, 9).setValues([vals]); }
  else sh.getRange(nextRow_(sh), 1, 1, 9).setValues([vals]);
  let mailed = false;
  if (fresh) mailed = mail_(email, '체험 코드가 나왔어요', '안전거리 지키기 체험 등록이 끝났어요.\n\n체험 코드: ' + code + '\n\n다른 기기에서는 게임 첫 화면의 "이미 코드가 있어요"에 이 코드를 넣으면 이어서 할 수 있어요.\n등록 정보를 지우려면 게임 첫 화면의 "내 등록 삭제"를 누르세요.');
  return {ok:true, code:code, mailed:mailed};
}

// ===== 주행 기록 =====
function run_(code, q) {
  const r = q.run || {};
  const n = (v, lo, hi) => { v = Number(v); return isFinite(v) ? Math.min(hi, Math.max(lo, v)) : ''; };
  const vals = [code, now_(), clean_(r.stage, 30), clean_(r.veh, 60), clean_(r.cat, 12), n(r.m, 0, 60000), clean_(r.road, 12), n(r.v0, 0, 200), clean_(r.guide, 12),
    pick_(r.grade, GRADES), n(r.score, -10000, 10000), n(r.g, 0, 1), n(r.a, 0, 1), n(r.r, 0, 1), n(r.b, 0, 1), n(r.redT, 0, 600),
    r.react == null || r.react === '' ? '' : n(r.react, 0, 10), n(r.minGap, 0, 1000), r.crash ? 1 : 0, clean_(r.ty, 30), n(r.mult, 1, 3), n(r.band, 1, 10)].map(safe_);
  const sh = sheet_(T_RUN, H_RUN);
  sh.getRange(nextRow_(sh), 1, 1, vals.length).setValues([vals]);
  return {ok:true};
}

// ===== 만족도 =====
function fb_(code, q) {
  const f = q.fb || {}, sat = Math.round(Number(f.sat)), nps = Math.round(Number(f.nps));
  if (!(sat >= 1 && sat <= 5) || !(nps >= 0 && nps <= 10)) return {ok:false, err:'INPUT'};
  const text = mask_(clean_(f.text, 300));
  const vals = [code, now_(), clean_(f.stage, 30), pick_(f.grade, GRADES), sat, nps, clean_(f.help, 200), text].map(safe_);
  const sh = sheet_(T_FB, H_FB);
  sh.getRange(nextRow_(sh), 1, 1, vals.length).setValues([vals]);
  return {ok:true};
}

// ===== 내 등록 삭제 (이메일 확인) =====
function withdraw_(code, q) {
  const email = normEmail_(q.email);
  if (!email || codeOf_(email) !== code) return {ok:false, err:'MATCH'};
  [[T_REG, H_REG], [T_RUN, H_RUN], [T_FB, H_FB]].forEach(([t, h]) => {
    const sh = sheet_(t, h), last = sh.getLastRow();
    if (last < 2) return;
    const col = sh.getRange(2, 1, last - 1, 1).getValues();
    for (let i = 0; i < col.length; i++) if (String(col[i][0]) === code) sh.getRange(i + 2, 1, 1, h.length).clearContent();  // 줄을 지우지 않고 비움 (수식 열 보호)
  });
  return {ok:true};
}

// ===== 도우미 =====
function sheet_(name, head) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  if (!String(sh.getRange(1, 1).getValue())) { sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold'); sh.setFrozenRows(1); }
  return sh;
}
// A열에서 마지막으로 값이 있는 줄 다음 (오른쪽 수식 열은 무시)
function nextRow_(sh) {
  const last = sh.getLastRow(); if (last < 2) return 2;
  const col = sh.getRange(1, 1, last, 1).getValues();
  for (let i = col.length - 1; i >= 0; i--) if (String(col[i][0]) !== '') return i + 2;
  return 2;
}
function findRow_(sh, code) {
  const last = sh.getLastRow(); if (last < 2) return 0;
  const col = sh.getRange(2, 1, last - 1, 1).getValues();
  for (let i = 0; i < col.length; i++) if (String(col[i][0]) === code) return i + 2;
  return 0;
}
// 게임 화면과 같은 방식: SHA-256(이메일|kcl-sg-v1) 앞 6바이트 → 6글자 + 확인 글자 1개
function codeOf_(email) {
  const h = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, email + '|kcl-sg-v1', Utilities.Charset.UTF_8);
  let c = '', sum = 0;
  for (let i = 0; i < 6; i++) { const v = ((h[i] + 256) % 256) % 32; c += B32[v]; sum += v * (i + 1); }
  return 'SG-' + c + B32[sum % 32];
}
function codeOk_(s) {
  const m = /^SG-([A-Z2-9]{7})$/.exec(String(s || '').toUpperCase().trim());
  if (!m) return '';
  let sum = 0; for (let i = 0; i < 6; i++) { const v = B32.indexOf(m[1][i]); if (v < 0) return ''; sum += v * (i + 1); }
  return B32[sum % 32] === m[1][6] ? 'SG-' + m[1] : '';
}
function mask_(t) { return t.replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, '[이메일 가림]').replace(/(\+?\d[\d\s-]{7,}\d)/g, '[번호 가림]'); }
function pick_(v, list) { v = String(v || ''); return list.indexOf(v) >= 0 ? v : ''; }
function mail_(to, subject, body) {
  if (!SEND_MAIL) return false;
  try {
    if (MailApp.getRemainingDailyQuota() < 1) return false;
    MailApp.sendEmail({to:to, subject:'[' + APP_NAME + '] ' + subject, name:APP_NAME,
      body: body + '\n\n게임 바로가기: ' + APP_URL + '\n\n이 메일은 체험 등록을 하신 분께만 보내요.\nKOREA CONTENTS LAB'});
    return true;
  } catch (e) { console.error(e); return false; }
}
function normEmail_(s) { s = String(s || '').trim().toLowerCase(); return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s) && s.length <= 120 ? s : ''; }
function clean_(s, max) { return String(s == null ? '' : s).replace(/[\r\n\t]/g, ' ').trim().slice(0, max); }
function safe_(v) { return (typeof v === 'string' && /^[=+\-@]/.test(v)) ? "'" + v : v; }
function now_() { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm'); }
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
