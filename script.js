const firebaseConfig = {
  apiKey: "AIzaSyCqfKoF0x5dkdsj83_lczbsm8tLQN3hzyQ",
  authDomain: "owners-login.firebaseapp.com",
  projectId: "owners-login",
  storageBucket: "owners-login.firebasestorage.app",
  messagingSenderId: "860477366916",
  measurementId: "G-DFJD58B505",
  appId: "1:860477366916:web:5a92f334a5b3a22c2e98d1" 
};

firebase.initializeApp(firebaseConfig);

const auth = firebase.auth();
const db = firebase.firestore();

// ===== メンテナンス画面：Firebase Remote Config =====
const remoteConfig = firebase.remoteConfig();

remoteConfig.settings = {
  fetchTimeoutMillis: 10000,
  minimumFetchIntervalMillis: 0
};

remoteConfig.defaultConfig = {
  maintenance_enabled: false
};

async function checkMaintenanceMode() {
  try {
    await remoteConfig.fetchAndActivate();

    const isMaintenance = remoteConfig.getBoolean("maintenance_enabled");

    // false のときは通常どおりサイトを表示する
    if (!isMaintenance) return;

    // すでに画面を追加している場合は二重に作らない
    if (document.getElementById("maintenanceScreen")) return;

    // 既存画面を隠す
    [
      "loginPage",
      "portal",
      "timeoutPage",
      "cookieConsentBanner",
      "cookieConsentSettings"
    ].forEach((id) => {
      const element = document.getElementById(id);
      if (element) {
        element.style.display = "none";
      }
    });

    document.body.style.overflow = "hidden";

    // メンテナンス画面を追加
    const maintenanceScreen = document.createElement("div");
    maintenanceScreen.id = "maintenanceScreen";

    maintenanceScreen.style.cssText = `
      position: fixed;
      z-index: 999999;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px;
      box-sizing: border-box;
      background: #f7f7f7;
      font-family: Arial, "Noto Sans JP", sans-serif;
      text-align: center;
    `;

    maintenanceScreen.innerHTML = `
      <main style="
        width: min(100%, 580px);
        padding: 52px 36px;
        box-sizing: border-box;
        border-top: 5px solid #d4002a;
        border-radius: 12px;
        background: #ffffff;
        box-shadow: 0 12px 36px rgba(0, 0, 0, 0.14);
      ">
        <div style="
          width: 72px;
          height: 72px;
          display: flex;
          align-items: center;
          justify-content: center;
          margin: 0 auto 22px;
          border-radius: 50%;
          background: #d4002a;
          color: #ffffff;
          font-size: 36px;
          font-weight: bold;
        ">!</div>

        <p style="
          margin: 0 0 12px;
          color: #d4002a;
          font-size: 13px;
          font-weight: bold;
          letter-spacing: 0.1em;
        ">オーナーズポータル</p>

        <h1 style="
          margin: 0 0 22px;
          color: #222222;
          font-size: 28px;
          line-height: 1.5;
        ">ただいまメンテナンス中です</h1>

        <p style="
          margin: 0;
          color: #555555;
          font-size: 16px;
          line-height: 2;
        ">
          あけましておめでとうございます。本年もどうぞよろしくお願いいたします。<br>
          ご不便をおかけして、大変申し訳ございません。<br>
          システムメンテナンスのため、現在ご利用いただけません。<br>
          恐れ入りますが、メンテナンス終了まで今しばらくお待ちください。<br>
      ２０２７年１月１日（金）６時００分以降に、あらためてアクセスしていただきますよう、よろしくお願いいたします。<br>
          ©2027 OwnersPotal
        </p>
      </main>
    `;

    document.body.appendChild(maintenanceScreen);
  } catch (error) {
    console.warn("メンテナンス設定を取得できませんでした。", error);
  }
}

checkMaintenanceMode();

// ===== 認証付きデータ取得API（Google Apps Script） =====
// お知らせ・募集状況・書類・修繕状況・年間収支はこのAPIから取得します。
// 建物定期報告書は専用APIから取得します。
const SECURE_API_URL =
  "https://script.google.com/macros/s/AKfycbxSnwnJiR_dtybKS40qVqV3sG7IfN_XDqnbofAkLv2ikwzs2w1LNhbVYRnJj88pFsAhoA/exec";

// Deploy VersionHistory.gs as a separate Google Apps Script web app and paste its URL here.
const VERSION_HISTORY_API_URL =
  "https://script.google.com/macros/s/AKfycbx6k2IqTHKLUzTq2EXNL2ROOrv941mnfxUXDjwUlEA4qPF7lCpyNrhArM537jBqzsYa/exec";

// Deploy InspectionReport.gs as a web app and paste its URL here.
const INSPECTION_REPORT_API_URL = "https://script.google.com/macros/s/AKfycbzXpkgExd-klnSlig6pyygvHKfHCZrwXaJPK1JlV0ZKxqPodkjTFkyGEtObEFK300ml/exec";

// Deploy Inquiry.gs as a web app and paste its URL here.
const INQUIRY_API_URL = "https://script.google.com/macros/s/AKfycbxYgwMrupg8auqVVugdepmoOsAZFoJ5KFG30IJxGyhwWbwzarBoqJ9eOBUBV_ZivCVwbQ/exec";

// Deploy Receipts.gs as a separate web app and paste its URL here.
const RECEIPTS_API_URL = "https://script.google.com/macros/s/AKfycbxohAHn7Hlrj8Mxj9o0UUyRQwAX8fYT26NKWWIQmi3e9HTP70JLTUSuBC9HHBZZJBFF/exec";

// type: "notices" / "recruit" / "documents" / "repair" / "incomeStatement" /
//       "constructionStatus"

// ログイン直後などに複数種類のデータをまとめて1回のリクエストで取得しておき、
// fetchSecureCsv() が個別に呼ばれた際はここから返すことで、通信回数を減らす。
let __batchCsvCache = null; // { type: csvTextまたは{error:...} }

async function fetchSecureCsvBatch(types) {
  const idToken = auth.currentUser ? await auth.currentUser.getIdToken() : null;

  if (!idToken) {
    throw new Error("ログインしていません");
  }

  const res = await fetch(
    `${SECURE_API_URL}?idToken=${encodeURIComponent(
      idToken
    )}&type=${encodeURIComponent(types.join(","))}`,
    { cache: "no-store" }
  );
  const text = await res.text();

  return JSON.parse(text); // { type: csvText または {error: "..."} }
}

async function fetchSecureCsv(type) {
  // まとめ取得（バッチ）の結果がすでにあれば、それを使って通信を省略する
  if (
    __batchCsvCache &&
    Object.prototype.hasOwnProperty.call(__batchCsvCache, type)
  ) {
    const cached = __batchCsvCache[type];
    if (cached && typeof cached === "object" && cached.error) {
      throw new Error(cached.error);
    }
    return cached;
  }

  const idToken = auth.currentUser ? await auth.currentUser.getIdToken() : null;

  if (!idToken) {
    throw new Error("ログインしていません");
  }

  const res = await fetch(
    `${SECURE_API_URL}?idToken=${encodeURIComponent(
      idToken
    )}&type=${encodeURIComponent(type)}&ts=${Date.now()}`,
    { cache: "no-store" } // ブラウザに古い結果をキャッシュさせず、毎回必ず最新を取得する
  );
  const text = await res.text();

  // サーバー側がエラーを返した場合はJSON（{"error": "..."}）になっている
  if (text.trim().startsWith("{")) {
    let json;
    try {
      json = JSON.parse(text);
    } catch (e) {
      throw new Error("お知らせデータの形式が正しくありません。");
    }
    if (json.error) throw new Error(json.error);
  }

  // HTMLやJavaScriptのエラー応答をCSVとして画面へ表示しない
  if (/^(?:<!doctype|<html|<script|(?:const|let|var|function)\s)/i.test(text.trimStart())) {
    throw new Error("お知らせデータの形式が正しくありません。");
  }

  return text;
}

// 読んだお知らせ（アカウントごとにFirestoreへ保存し、端末をまたいで共有する）
let readNotices = [];
let allNoticeRows = [];
let currentNoticeYear = 2026;
let noticeYearInitialized = false;
let noticeInitialLoadPending = false;
let currentUserUid = null;
let currentUserEmail = null;
let noticeLoading = false;
let noticeRefreshTimerId = null;

// ===== CSVパース（ダブルクォート内の改行・カンマに対応） =====
// スプレッドシートのセルに長文（改行やカンマを含む文章）を入れても、
// 行が分裂して複数件に見えてしまわないようにするための共通処理。
function parseCSV(text) {
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (char === '"' && next === '"') {
        field += '"';
        i++;
      } else if (char === '"') {
        inQuotes = false;
      } else {
        field += char;
      }
    } else if (char === '"') {
      inQuotes = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\r") {
      // 無視（\r\n対策）
    } else if (char === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += char;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows;
}

function backHome() {
  showPage("home");
}

const properties = {
  "ルミナス・スターズ": {
    image:
      "https://mpg023.github.io/OwnersPortal/images/construction/cards/luminous-stars.JPG",
    address: "長野県塩尻市 広丘原新田 ２０６－１３",
    owner: "小松 　宗夫",

    contract: "フルパッケージ",
    office: "松本",
    staff: "鈴木  　康治",
    inspectionDate: "2026/11/27",
    cleaningDate: "2026/12/14【除雪日：12/20】",
    contractDate: "2025/02/20",
    completion: "2026/01/31",
    totalBuildings: "",
    totalUnits: "8戸",
    occupiedUnits: "7戸",
    moveOut: "1戸",
    futureOccupied: "7戸",
    futureRate: "100%"
  },

  小松住宅: {
    image:
      "https://mpg023.github.io/OwnersPortal/images/construction/cards/komatsu.JPG",
    address: "長野県塩尻市 広丘原新田 ２０６－１",
    owner: "小松 　宗夫",

    contract: "自主管理/一部不動産仲介",
    office: "塩尻",
    staff: "小松　泰輝",
    salesstaff: "-",
    inspectionDate: "2026/10/27　(アフターサービス44年点検)",
    cleaningDate: "2026/10/31",
    contractDate: "-",
    completion: "1982/10/25",
    totalBuildings: "4戸",
    totalUnits: "4戸",
    occupiedUnits: "4戸",
    moveOut: "0戸",
    futureOccupied: "4戸",
    futureRate: "100%"
  }
};

function getBuildingAge(completionDate) {
  const built = new Date(completionDate);
  if (Number.isNaN(built.getTime())) {
    return "-";
  }

  const today = new Date();
  let years = today.getFullYear() - built.getFullYear();
  let months = today.getMonth() - built.getMonth();

  if (today.getDate() < built.getDate()) {
    months--;
  }

  if (months < 0) {
    years--;
    months += 12;
  }

  return `築${years}年${months}ヶ月`;
}

function showDetail(name) {
  const item = properties[name];

  if (!item) return;

  hideAllPages();

  document.getElementById("detail").classList.add("active");

  document.getElementById("buildingName").textContent = name;
  document.getElementById("contract").textContent = item.contract;
  document.getElementById("office").textContent = item.office;
  document.getElementById("staff").textContent = item.staff;

  document.getElementById("inspectionDate").textContent =
    item.inspectionDate || "未登録";
  document.getElementById("cleaningDate").textContent =
    item.cleaningDate || "未登録";
  document.getElementById("contractDate").textContent = item.contractDate;
  document.getElementById("completion").textContent = item.completion;
  document.getElementById("age").textContent = getBuildingAge(item.completion);

  document.getElementById("totalBuildings").textContent = item.totalBuildings;
  document.getElementById("occupiedUnits").textContent = item.occupiedUnits;

document.getElementById("totalBuildings").textContent = item.totalUnits;
document.getElementById("occupiedUnits").textContent = item.occupiedUnits;

document.getElementById("occupancyRate").textContent =
  calcOccupancyRate(item.totalUnits, item.occupiedUnits);
  document.getElementById("moveOut").textContent = item.moveOut;
  document.getElementById("futureOccupied").textContent = item.futureOccupied;
  document.getElementById("futureRate").textContent = item.futureRate;

  const totalBuildingsRow = document.getElementById("totalBuildingsRow");

  if (name === "ルミナス・スターズ") {
    totalBuildingsRow.style.display = "none";
  } else {
    totalBuildingsRow.style.display = "";
  }

  const historyButton = document.getElementById("historyButton");

  if (name === "ルミナス・スターズ") {
    historyButton.style.display = "";
  } else {
    historyButton.style.display = "none";
  }
}

// ===== ログイン／ログアウト =====
// 画面の切り替えは firebase.auth().onAuthStateChanged が一元管理する。
// login()/logout() はFirebaseへの認証操作のみを行う。

let loginInProgress = false;

async function login() {
  if (loginInProgress) return;
  loginInProgress = true;

  const overlay = document.getElementById("loadingOverlay");
  if (overlay) overlay.style.display = "flex";

  const email = document.getElementById("email").value;
  const password = document.getElementById("password").value;
  const rememberMe = document.getElementById("rememberMeCheckbox").checked;

  // 「記憶する」がオンならブラウザを閉じてもログイン状態を保持（Firebase標準のセッション機能）。
  // オフなら、このタブを閉じたらログイン状態は破棄される。
  // パスワードそのものはどこにも保存しない（ブラウザ自体のパスワード保存機能に任せる）。
  const persistence = rememberMe
    ? firebase.auth.Auth.Persistence.LOCAL
    : firebase.auth.Auth.Persistence.SESSION;

  let loginSucceeded = false;
  try {
    // 描画を1フレーム挟み、認証通信の開始前にLoadingを表示する
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve))
    );

    await auth.setPersistence(persistence);
    await auth.signInWithEmailAndPassword(email, password);

    // 入力の手間を減らすため、メールアドレスのみ記憶する（パスワードは保存しない）
    if (rememberMe) {
      localStorage.setItem("rememberedEmail", email);
    } else {
      localStorage.removeItem("rememberedEmail");
    }
    loginSucceeded = true;
  } catch (error) {
    if (overlay) overlay.style.display = "none";
    alert("ログイン失敗\n" + error.message);
  } finally {
    loginInProgress = false;
    // 成功時は、認証後のホーム画面切り替えがLoadingを閉じる
    if (!loginSucceeded && overlay) overlay.style.display = "none";
  }
}

// フォーム送信として扱うことで、ブラウザー標準の送信を使用します。
document.addEventListener("DOMContentLoaded", () => {
  const loginForm = document.getElementById("loginForm");
  const emailInput = document.getElementById("email");
  const passwordInput = document.getElementById("password");

  if (!loginForm || !emailInput || !passwordInput) return;

  loginForm.addEventListener("submit", (event) => {
    event.preventDefault();

    if (loginForm.reportValidity()) {
      login();
    }
  });

  [emailInput, passwordInput].forEach((input) => {
    input.addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      if (event.isComposing) return;
      if (event.repeat) return;

      event.preventDefault();
      event.stopPropagation();

      if (loginForm.reportValidity()) {
        login();
      }
    });
  });
});
  
// ページ読み込み時、記憶されたメールアドレスがあれば入力欄に復元する（パスワードは復元しない）
function restoreRememberedLogin() {
  // 以前のバージョンで保存されていた平文パスワードが端末に残っていれば削除する
  localStorage.removeItem("rememberedPassword");

  const email = localStorage.getItem("rememberedEmail");

  if (email) {
    const emailInput = document.getElementById("email");
    const rememberCheckbox = document.getElementById("rememberMeCheckbox");

    if (emailInput) emailInput.value = email;
    if (rememberCheckbox) rememberCheckbox.checked = true;
  }
}

function logout() {
  const result = confirm("ログアウトしてもよろしいですか？");

  if (!result) {
    return;
  }

  auth
    .signOut()
    .then(() => {
      localStorage.removeItem("loggedIn");
      document.getElementById("portal").style.display = "none";
      document.getElementById("loginPage").style.display = "flex";
    })
    .catch((error) => {
      console.error(error);
    });
}

// ===== 自動ログアウト（一定時間操作がない場合） =====

// 何も操作がない状態が続いた場合に自動的にログアウトするまでの時間
const LOGOUT_TIMEOUT_MS = 30 * 60 * 1000; // 30分

let logoutTimer = null;

function resetLogoutTimer() {
  if (logoutTimer) {
    clearTimeout(logoutTimer);
  }

  logoutTimer = setTimeout(handleInactivityTimeout, LOGOUT_TIMEOUT_MS);
}

function handleInactivityTimeout() {
  auth.signOut().catch((error) => {
    console.error(error);
  });

  localStorage.removeItem("loggedIn");

  document.getElementById("portal").style.display = "none";
  document.getElementById("loginPage").style.display = "none";
  document.body.classList.add("timeout-active");
  document.getElementById("timeoutPage").style.display = "block";
  document.querySelector("#timeoutPage .timeout-btn")?.focus();
}

function goToLoginFromTimeout() {
  document.getElementById("timeoutPage").style.display = "none";
  document.body.classList.remove("timeout-active");
  document.getElementById("loginPage").style.display = "flex";
}

const timeoutBlockedEvents = [
  "click",
  "dblclick",
  "pointerdown",
  "pointerup",
  "mousedown",
  "mouseup",
  "touchstart",
  "touchend",
  "touchmove",
  "pointermove",
  "keydown",
  "keyup",
  "keypress",
  "submit",
  "change",
  "input",
  "beforeinput",
  "wheel",
  "scroll",
  "contextmenu",
  "dragstart"
];

timeoutBlockedEvents.forEach((eventName) => {
  document.addEventListener(
    eventName,
    (event) => {
      const timeoutPage = document.getElementById("timeoutPage");
      if (!timeoutPage || timeoutPage.style.display === "none") return;

      const loginButton = event.target.closest?.("#timeoutPage .timeout-btn");
      const loginButtonPointerEvents = [
        "pointerdown",
        "pointerup",
        "mousedown",
        "mouseup",
        "touchstart",
        "touchend"
      ];
      if (
        loginButton &&
        (loginButtonPointerEvents.includes(event.type) ||
          (event.type === "click" && event.detail > 0))
      ) return;

      event.preventDefault();
      event.stopImmediatePropagation();
    },
    true
  );
});

// ログイン中のみ、操作があるたびに自動ログアウトのタイマーをリセットする
["mousemove", "mousedown", "keydown", "touchstart", "scroll"].forEach(
  (eventName) => {
    document.addEventListener(eventName, () => {
      if (localStorage.getItem("loggedIn") === "true") {
        resetLogoutTimer();
      }
    });
  }
);

document.addEventListener("DOMContentLoaded", () => {
    noticeInitialLoadPending = true;
  setNoticeMenuLoading(true);
  restoreRememberedLogin();

  const today = new Date();

  // 2026年固定
  let currentYear = 2026;
  let currentMonth = today.getMonth() + 1;

  // 今日の日
  const day = today.getDate();

  document.querySelectorAll(".auto-date").forEach((box) => {
    box.textContent = `${currentMonth}月${day}日現在の最新情報を表示しています。`;
  });

  createHomeCards();

  normalizeNoticeButton();

  // Firebaseの認証確認が完了するまでの間、前回のログイン状態を仮表示する
  // （チラつき防止）。最終的な画面の確定は onAuthStateChanged が行う。
  if (localStorage.getItem("loggedIn") === "true") {
    document.getElementById("loginPage").style.display = "none";
    document.getElementById("portal").style.display = "block";
  } else {
    document.getElementById("loginPage").style.display = "flex";
    document.getElementById("portal").style.display = "none";
    loadNotices();
  }
});

function togglePassword() {
  const password = document.getElementById("password");

  if (password.type === "password") {
    password.type = "text";
  } else {
    password.type = "password";
  }
}

// 下部のお知らせボタンを他のボタンと同じスタイル／挙動に揃える
function normalizeNoticeButton() {
  const selectors = [
    "#noticeButton",
    "#noticeBtn",
    ".notice-button",
    "#bottomNotice",
    "#bottomNoticeBtn",
    "#openNoticeButton"
  ];

  selectors.forEach((sel) => {
    const el = document.querySelector(sel);
    if (!el) return;

    el.classList.add("recruit-btn");

    el.onclick = (e) => {
      e.stopPropagation();
      showPage("noticeListPage");
    };

    if (!el.textContent.trim()) el.textContent = "お知らせ";
  });
}

async function loadUserProfile(user) {
  const candidateCollections = ["kk-4365 User", "tk-0814 User"];

  const results = await Promise.allSettled(
    candidateCollections.map((collectionName) =>
      db.collection(collectionName).doc(user.uid).get()
    )
  );

  let data = null;

  results.forEach((result, i) => {
    if (result.status === "fulfilled") {
      if (result.value.exists && !data) {
        data = result.value.data();
      }
    } else {
      console.error(
        `オーナー情報の取得に失敗しました (${candidateCollections[i]}):`,
        result.reason
      );
    }
  });

  const displayName =
    data && data.Name ? `${data.Name} 様` : "取得できませんでした";

  const ownerNameEl = document.getElementById("ownerName");
  if (ownerNameEl) ownerNameEl.textContent = displayName;

  const ownerRoleEl = document.getElementById("ownerRole");
  if (ownerRoleEl) ownerRoleEl.textContent = data ? data.Role || "" : "";

  const ownerNameBarEl = document.getElementById("ownerNameBar");
  if (ownerNameBarEl) ownerNameBarEl.textContent = displayName;

  if (!data) {
    console.warn(
      "オーナー情報が見つかりませんでした。UID:",
      user.uid,
      "— Firestoreの「kk-4365 User」「tk-0814 User」コレクション内のドキュメントIDが、このUIDと一致しているか確認してください。"
    );
  }
}

// ===== ログイン直後に全データを先読みする =====
// これにより、各ページを開いたときに毎回読み込み待ちが発生せず、即座に表示される。
//
// 「前回表示していた内容をまず即座に出し、裏側で最新版を取得して更新する」方式にすることで、
// 通信を待たせずに開いた瞬間から画面が表示され、かつ内容は常に最新に保たれる。
const PRELOAD_TYPES = [
  "notices",
  "recruit",
  "documents",
  "repair",
  "incomeStatement",
  "constructionStatus"
];

const PRELOAD_CACHE_KEY = "preloadDataCache_v1";

function savePreloadCache(batch) {
  try {
    localStorage.setItem(PRELOAD_CACHE_KEY, JSON.stringify(batch));
  } catch (e) {
    console.warn("先読みキャッシュの保存に失敗しました：", e);
  }
}

function loadPreloadCache() {
  try {
    const raw = localStorage.getItem(PRELOAD_CACHE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

// 「取得済み」フラグを一旦リセットし、次のrunAllLoaders()で必ず読み直させる
// （お支払いは専用のキャッシュ・再試行機構を持つため、ここでは対象外にする）
function resetPreloadFlags() {
  recruitStatusLoaded = false;
  documentsLoaded = false;
  repairLoaded = false;
  incomeLoaded = false;
  inspectionDataLoaded = false;
  constructionDataLoaded = false;
}

async function runAllLoaders() {
  const results = await Promise.allSettled([
    loadNotices(),
    ensureRecruitLoaded(),
    ensureDocumentsLoaded(),
    ensureRepairLoaded(),
    loadIncome(),
    loadInspectionData(),
    ensureConstructionStatusLoaded()
  ]);

  results.forEach((r) => {
    if (r.status === "rejected") {
      console.error("読み込みに失敗した項目があります：", r.reason);
    }
  });
}

async function preloadAllData() {
  // お支払いは専用のキャッシュ・再試行機構をすでに持っているため、並行して1回だけ呼ぶ
  loadPayments();

  // ① 前回取得してあった内容が端末に残っていれば、まずそれで即座に表示する
  //    （通信を待たせず、開いた瞬間に前回の内容が見える状態にする）
  const cached = loadPreloadCache();
  if (cached) {
    __batchCsvCache = cached;
    await runAllLoaders();
    __batchCsvCache = null;
  }

  // ② 裏側で最新のデータをまとめて1回のリクエストで取得し直し、取れ次第画面を更新する
  try {
    const fresh = await fetchSecureCsvBatch(PRELOAD_TYPES);

    savePreloadCache(fresh); // 次回開いたときのために保存しておく

    __batchCsvCache = fresh;
    resetPreloadFlags(); // 上のキャッシュ表示で立った「取得済み」フラグを解除し、必ず読み直させる
    await runAllLoaders();
    __batchCsvCache = null;
  } catch (e) {
    console.error(
      "最新データの取得に失敗しました（前回表示した内容のままになっています）：",
      e
    );
  }
}

firebase.auth().onAuthStateChanged(async (user) => {
  if (user) {
    noticeInitialLoadPending = true;
setNoticeMenuLoading(true);
    console.log("UID:", user.uid);

    localStorage.setItem("loggedIn", "true");
    document.getElementById("loginPage").style.display = "none";
    document.getElementById("portal").style.display = "block";

    currentUserUid = user.uid;
    currentUserEmail = user.email;

    loadUserProfile(user);
    await loadReadNotices(user.uid); // 既読状態を先に読み込んでから
    preloadAllData(); // ログイン直後に全データを先読みしておく
    // 認証状態の再通知時にもタイマーを重複させない
    if (noticeRefreshTimerId) clearInterval(noticeRefreshTimerId);
    noticeRefreshTimerId = setInterval(loadNotices, 30000);
    backHome();
    resetLogoutTimer();
  } else {
    if (noticeRefreshTimerId) {
      clearInterval(noticeRefreshTimerId);
      noticeRefreshTimerId = null;
    }
    currentUserUid = null;
    localStorage.removeItem("loggedIn");
    document.getElementById("loginPage").style.display = "flex";
    document.getElementById("portal").style.display = "none";
  }
});

function createHomeCards() {
  const container = document.getElementById("propertyContainer");
  if (!container) return;

  container.innerHTML = "";

  Object.keys(properties).forEach((name) => {
    const item = properties[name];

    const card = document.createElement("div");
    card.className = "property-card";

    card.innerHTML = `

      <h3 class="card-title">${name}</h3>

      <div class="card-content">

        <div class="card-image">
          <img src="${item.image}" onerror="this.style.display='none'">
        </div>

        <div class="card-info">

          <div class="card-button-area">

            <button class="recruit-btn"
              onclick="event.stopPropagation();
              ${
                name === "ルミナス・スターズ"
                  ? "showPage('building-status')"
                  : "showPage('komatsu-status')"
              }">
              入居募集状況
            </button>

            ${
              name === "ルミナス・スターズ"
                ? `
                <button class="history-btn"
                onclick="event.stopPropagation();openPhotoMenu('ルミナス・スターズ');">
                建物に関する写真
                </button>
                `
                : `
                <button class="history-btn"
                onclick="event.stopPropagation();openPhotoMenu('小松住宅');">
                建物に関する写真
                </button>
                `
　　　　　　　　}

<button class="repair-btn"
onclick="event.stopPropagation();
openDocumentMenu('${name}');">
建物に関する書類
</button>

          </div>

          <table class="card-table">

            <tr>
              <th>所在地</th>
              <td>${item.address}</td>
            </tr>

            <tr>
              <th>ご契約者様</th>
              <td>${item.owner}</td>
            </tr>

            <tr>
              <th>契約形態</th>
              <td>${item.contract}</td>
            </tr>

            <tr>
              <th>管理営業所</th>
              <td>${item.office}</td>
            </tr>

            <tr>
              <th>担当者</th>
              <td>${item.staff}</td>
            </tr>

            <tr>
              <th>点検実施日</th>
              <td>${item.inspectionDate || "-"}</td>
            </tr>

            <tr>
              <th>清掃実施日</th>
              <td>${item.cleaningDate || "-"}</td>
            </tr>

          </table>

        </div>

      </div>

      <div class="summary-table">

        <div class="summary-head">契約日</div>
        <div class="summary-head">完工日</div>
        <div class="summary-head">築年数</div>

        <div class="summary-value">${item.contractDate}</div>
        <div class="summary-value">${item.completion}</div>
        <div class="summary-value">${getBuildingAge(item.completion)}</div>

        <div class="summary-head">
          ${name === "小松住宅" ? "戸数" : "戸数"}
        </div>

        <div class="summary-head">
          ${name === "小松住宅" ? "入居戸数" : "入居戸数"}
        </div>

        <div class="summary-head">入居率</div>

        <div class="summary-value">
         ${item.totalUnits}
        </div>

        <div class="summary-value">
          ${item.occupiedUnits}
        </div>

        <div class="summary-value">
        ${calcOccupancyRate(item.totalUnits, item.occupiedUnits)}
        </div>

      </div>

    `;

    container.appendChild(card);
  });
}

function showPage(pageId) {
  const overlay = document.getElementById("loadingOverlay");
  const loadingText = overlay?.querySelector(".loading-text");
  const defaultLoadingText = loadingText?.textContent;
  if (loadingText) {
    if (pageId === "versionHistory") {
      loadingText.textContent =
        "バージョン履歴を読み込んでいます。しばらくお待ちください。";
    } else if (pageId === "newInquiry") {
      loadingText.textContent =
        "新規お問い合わせを読み込んでいます。しばらくお待ちください。";
    }
  }
  if (overlay) overlay.style.display = "flex";

  setTimeout(async () => {
    try {
      hideAllPages();

      const page = document.getElementById(pageId);

      if (page) {
        page.classList.add("active");
      }

      // ★追加
      if (pageId === "buildingInfo") {
        createHomeCards();
      }

      if (pageId === "noticeListPage") {
        loadNotices();
      }

      if (pageId === "versionHistory") {
        await loadVersionHistory();
      }

      if (pageId === "inquiry") {
        await loadInquiryHistory();
      }

      if (pageId === "paymentPage") {
        loadPayments();
      }

      if (pageId === "receiptsPage") {
        await loadReceipts();
      }

      if (pageId === "komatsu-status") {
        loadRecruitStatus("小松住宅");
      }

      if (pageId === "building-status") {
        loadRecruitStatus("ルミナス・スターズ");
      }

      if (pageId === "dashboard") {
        renderDashboardCharts();
      }

      if (pageId === "ownerInfo") {
        renderSettingsPage();
      }
    } catch (e) {
      console.error(e);
    } finally {
      // どんな場合でも必ずローディング画面を閉じる
      if (overlay) overlay.style.display = "none";
      if (loadingText && defaultLoadingText !== undefined) {
        loadingText.textContent = defaultLoadingText;
      }
    }
  }, 500);
}

async function requestInquiryApi(action, values = {}) {
  if (!INQUIRY_API_URL) {
    throw new Error("お問い合わせAPIのURLをscript.jsに設定してください。");
  }

  const idToken = auth.currentUser ? await auth.currentUser.getIdToken() : null;
  if (!idToken) {
    throw new Error("ログインしていません。再度ログインしてください。");
  }

  const response = await fetch(INQUIRY_API_URL, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ action, idToken, ...values }),
    cache: "no-store"
  });
  const responseText = await response.text();
  let result;

  try {
    result = JSON.parse(responseText);
  } catch {
    throw new Error(
      `お問い合わせAPIがJSON以外の応答を返しました（HTTP ${response.status}）。`
    );
  }

  if (!response.ok || !result || result.ok !== true) {
    throw new Error(result?.message || "お問い合わせAPIとの通信に失敗しました。");
  }

  return result;
}

let inquiryHistory = [];

async function loadInquiryHistory() {
  const status = document.getElementById("inquiryHistoryStatus");
  const list = document.getElementById("inquiryHistoryList");
  if (!status || !list) return;

  status.textContent = "お問い合わせ履歴を読み込んでいます。";
  list.replaceChildren();

  try {
    const result = await requestInquiryApi("list");
    if (!Array.isArray(result.inquiries)) {
      throw new Error("お問い合わせAPIから正しい履歴データが返されませんでした。");
    }

    inquiryHistory = result.inquiries;
    renderInquiryHistory();
  } catch (error) {
    console.error("お問い合わせ履歴の読み込みに失敗しました。", error);
    inquiryHistory = [];
    status.textContent =
      error.message || "お問い合わせ履歴を読み込めませんでした。";
  }
}

function renderInquiryHistory() {
  const status = document.getElementById("inquiryHistoryStatus");
  const list = document.getElementById("inquiryHistoryList");
  const filter = document.getElementById("inquiryStatusFilter");
  if (!status || !list || !filter) return;

  list.replaceChildren();
  const selectedStatus = filter.value;
  const inquiries = inquiryHistory.filter((inquiry) => {
    if (selectedStatus === "answered") return inquiry.status === "回答あり";
    if (selectedStatus === "waiting") return inquiry.status === "回答待ち";
    return true;
  });

  if (inquiries.length === 0) {
    status.textContent = inquiryHistory.length === 0
      ? "お問い合わせ履歴はありません。"
      : "選択した回答状況のお問い合わせはありません。";
    return;
  }

  status.textContent = "";
  inquiries.forEach((inquiry, index) => {
    const article = document.createElement("article");
    article.className = "inquiry-history-entry";

    const summary = document.createElement("button");
    summary.type = "button";
    summary.className = "inquiry-history-summary";
    summary.setAttribute("aria-expanded", "false");

    const summaryContent = document.createElement("span");
    summaryContent.className = "inquiry-history-summary-content";

    const titleRow = document.createElement("span");
    titleRow.className = "inquiry-history-title-row";

    const statusBadge = document.createElement("span");
    statusBadge.className = "inquiry-history-status-badge";
    statusBadge.textContent = inquiry.status || "回答待ち";
    statusBadge.dataset.status = inquiry.status === "回答あり" ? "answered" : "waiting";

    const subject = document.createElement("span");
    subject.className = "inquiry-history-subject";
    subject.textContent = inquiry.subject || "（件名なし）";
    titleRow.append(statusBadge, subject);

    const metadata = document.createElement("span");
    metadata.className = "inquiry-history-summary-meta";

    [
      ["カテゴリ", inquiry.category],
      ["お問い合わせ日", inquiry.date]
    ].forEach(([label, value]) => {
      if (!value) return;
      const metaItem = document.createElement("span");
      metaItem.className = "inquiry-history-meta-item";

      const metaLabel = document.createElement("span");
      metaLabel.className = "inquiry-history-meta-label";
      metaLabel.textContent = label;

      const item = document.createElement("span");
      item.className = "inquiry-history-meta-value";
      if (label === "お問い合わせ日") {
        const dateMatch = String(value).match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
        item.textContent = dateMatch
          ? `${dateMatch[1]}/${dateMatch[2].padStart(2, "0")}/${dateMatch[3].padStart(2, "0")}`
          : value;
      } else {
        item.textContent = value;
      }

      metaItem.append(metaLabel, item);
      metadata.appendChild(metaItem);
    });

    summaryContent.append(titleRow, metadata);

    const chevron = document.createElement("span");
    chevron.className = "inquiry-history-chevron";
    chevron.setAttribute("aria-hidden", "true");

    const details = document.createElement("div");
    details.className = "inquiry-history-details";
    details.id = `inquiry-history-details-${index}`;
    details.hidden = true;
    summary.setAttribute("aria-controls", details.id);
    summary.append(summaryContent, chevron);

    const message = document.createElement("p");
    message.className = "inquiry-history-message";
    message.textContent = inquiry.message || "";
    const messageSection = document.createElement("div");
    messageSection.className = "inquiry-history-detail-section";
    const messageLabel = document.createElement("strong");
    messageLabel.textContent = "お問い合わせ内容";
    messageSection.append(messageLabel, message);
    details.appendChild(messageSection);

    if (inquiry.reply) {
      const answer = document.createElement("div");
      answer.className = "inquiry-answer";
      const answerLabel = document.createElement("strong");
      answerLabel.textContent = "管理者からの回答";
      const answerText = document.createElement("p");
      answerText.textContent = inquiry.reply;

      if (inquiry.repliedAt) {
        const answerDate = document.createElement("span");
        answerDate.className = "inquiry-answer-date";
        const dateMatch = String(inquiry.repliedAt).match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
        const formattedDate = dateMatch
          ? `${dateMatch[1]}/${dateMatch[2].padStart(2, "0")}/${dateMatch[3].padStart(2, "0")}`
          : inquiry.repliedAt;
        answerDate.textContent = `回答日：${formattedDate}`;
        answer.append(answerLabel, answerDate, answerText);
      } else {
        answer.append(answerLabel, answerText);
      }

      details.appendChild(answer);
    }

    summary.addEventListener("click", () => {
      const expanded = summary.getAttribute("aria-expanded") === "true";
      summary.setAttribute("aria-expanded", String(!expanded));
      details.hidden = expanded;
    });

    article.append(summary, details);
    list.appendChild(article);
  });
}

async function submitInquiry(event) {
  event.preventDefault();
  const form = document.getElementById("inquiryForm");
  const status = document.getElementById("inquiryFormStatus");
  const submitButton = document.getElementById("inquirySubmitButton");
  if (!form || !status || !submitButton) return;

  const formData = new FormData(form);
  const subject = String(formData.get("subject") || "").trim();
  const message = String(formData.get("message") || "").trim();
  const category = String(formData.get("category") || "").trim();

  if (!category || !subject || !message) {
    status.textContent = "カテゴリ、件名、お問い合わせ内容を入力してください。";
    return;
  }

  submitButton.disabled = true;
  status.textContent = "お問い合わせを送信しています。";

  try {
    const result = await requestInquiryApi("submit", {
      category,
      subject,
      message
    });
    form.reset();
    status.textContent = result.notificationSent === true
      ? "お問い合わせを送信し、管理者へ通知しました。"
      : result.message ||
        "お問い合わせは受け付けましたが、管理者へのメール通知を確認できませんでした。";
  } catch (error) {
    console.error("お問い合わせの送信に失敗しました。", error);
    status.textContent = error.message || "お問い合わせを送信できませんでした。";
  } finally {
    submitButton.disabled = false;
  }
}

async function requestVersionHistory(action) {
  if (!VERSION_HISTORY_API_URL) {
    throw new Error("バージョン履歴APIのURLがまだ設定されていません。");
  }

  const idToken = auth.currentUser ? await auth.currentUser.getIdToken() : null;
  if (!idToken) {
    throw new Error("ログインしていません。再度ログインしてください。");
  }

  const response = await fetch(VERSION_HISTORY_API_URL, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ action, idToken }),
    cache: "no-store"
  });
  const responseText = await response.text();
  let result;
  try {
    result = JSON.parse(responseText);
  } catch {
    throw new Error(
      `バージョン履歴APIがJSON以外の応答を返しました（HTTP ${response.status}）。`
    );
  }

  if (!response.ok || !result || result.ok !== true) {
    throw new Error(result?.message || "バージョン履歴APIとの通信に失敗しました。");
  }

  return result;
}

function createVersionHistoryEntry(entry) {
  const article = document.createElement("article");
  article.className = "version-history-entry";

  const header = document.createElement("div");
  header.className = "version-history-entry-header";

  const version = document.createElement("h3");
  version.textContent = entry.version;

  const date = document.createElement("time");
  date.className = "version-history-entry-date";
  date.dateTime = entry.date;
  date.textContent = entry.date;

  const description = document.createElement("p");
  description.className = "version-history-entry-description";
  description.textContent = entry.description;

  header.append(version, date);
  article.append(header, description);
  return article;
}

async function loadVersionHistory() {
  const status = document.getElementById("versionHistoryStatus");
  const list = document.getElementById("versionHistoryList");
  if (!status || !list) return;

  status.textContent = "バージョン履歴を読み込んでいます。";
  list.replaceChildren();

  try {
    const result = await requestVersionHistory("list");
    if (!Array.isArray(result.entries)) {
      throw new Error("APIから正しい履歴データが返されませんでした。");
    }

    result.entries.forEach((entry) => {
      list.appendChild(createVersionHistoryEntry(entry));
    });

    if (result.entries.length === 0) {
      status.textContent = "バージョン履歴はまだありません。";
    } else {
      status.textContent = "履歴を新しい順に表示しています。";
    }
  } catch (error) {
    console.error("バージョン履歴の読み込みに失敗しました。", error);
    status.textContent = error.message || "バージョン履歴を読み込めませんでした。";
  }
}

// ===== 建物完成までの歩み =====

let historyImages = [];
let historyIndex = 0;
let slideTimer = null;

async function loadHistory(buildingName = currentPhotoBuilding) {
  const main = document.getElementById("mainHistoryImage");
  const list = document.getElementById("historyList");

  if (!main || !list) return;

  if (slideTimer) {
    clearInterval(slideTimer);
    slideTimer = null;
  }

  const title = document.getElementById("buildingHistoryTitle");
  if (title) {
    title.textContent = buildingName
      ? `${buildingName} 建物完成までの歩み`
      : "建物完成までの歩み";
  }

  list.replaceChildren();
  main.removeAttribute("src");
  await ensureConstructionStatusLoaded();

  if (!constructionDataLoaded) {
    list.textContent = "写真を読み込めませんでした。時間をおいて再度お試しください。";
    historyImages = [];
    return;
  }

  historyImages = constructionData
    .filter(
      (row) =>
        row[0] === buildingName &&
        row[4] !== "スケジュール" &&
        typeof row[5] === "string" &&
        row[5].trim()
    )
    .sort((a, b) => (a[2] < b[2] ? 1 : a[2] > b[2] ? -1 : 0))
    .map((row) => toEmbeddablePdfImageUrl(row[5].trim()));
  historyIndex = 0;

  if (historyImages.length === 0) {
    list.textContent = "この建物の写真はまだ登録されていません。";
    return;
  }

  historyImages.forEach((img, index) => {
    const thumb = document.createElement("div");
    thumb.className = "history-thumb";
    thumb.addEventListener("click", () => showHistory(index));

    const number = document.createElement("div");
    number.style.width = "30px";
    number.style.textAlign = "center";
    number.textContent = String(index + 1);

    const image = document.createElement("img");
    image.src = img;
    image.alt = `工事写真 ${index + 1}`;
    image.onerror = () => {
      image.style.display = "none";
    };

    thumb.append(number, image);
    list.appendChild(thumb);
  });

  showHistory(0);
}

function showHistory(index) {
  if (historyImages.length === 0) return;
  historyIndex = index;
  const main = document.getElementById("mainHistoryImage");
  if (main) {
    main.style.display = "";
    main.src = historyImages[index];
  }
}

function nextHistory() {
  if (historyImages.length === 0) return;
  historyIndex++;

  if (historyIndex >= historyImages.length) {
    historyIndex = 0;
  }

  showHistory(historyIndex);
}

function prevHistory() {
  if (historyImages.length === 0) return;
  historyIndex--;

  if (historyIndex < 0) {
    historyIndex = historyImages.length - 1;
  }

  showHistory(historyIndex);
}

function openHistoryImage() {
  const modal = document.getElementById("imageModal");
  const modalImg = document.getElementById("modalImage");

  if (!modal || !modalImg || historyImages.length === 0) return;

  modal.style.display = "block";
  modalImg.src = historyImages[historyIndex];
}

function toggleSlide() {
  if (historyImages.length === 0) return;

  if (slideTimer) {
    clearInterval(slideTimer);
    slideTimer = null;
    return;
  }

  slideTimer = setInterval(nextHistory, 3000);
}

function closeModal() {
  const modal = document.getElementById("imageModal");
  if (modal) modal.style.display = "none";
}

function nextModal() {
  nextHistory();

  const modalImg = document.getElementById("modalImage");
  if (modalImg) modalImg.src = historyImages[historyIndex];
}

function prevModal() {
  prevHistory();

  const modalImg = document.getElementById("modalImage");
  if (modalImg) modalImg.src = historyImages[historyIndex];
}

// ===== 工事の状況 =====
//
// スプレッドシートの列構成：
// 1列目：建物名（例：ルミナス・スターズ／小松住宅）※物件一覧の建物名と完全に一致させてください
// 2列目：工事名（プロジェクトのタイトル。例：小松宗夫様集合住宅新築工事）
// 3列目：撮影日（例：2026/01/20）
// 4列目：工程（例：上棟〜完成）
// 5列目：カテゴリ（「定点写真」「他写真」「スケジュール」のいずれか。タブの絞り込みに使用）
// 6列目：写真URL（Googleドライブ等に保存し、「リンクを知っている全員が閲覧可」の共有リンク）

let constructionData = [];
let constructionDataLoaded = false;

let constructionAllPhotos = []; // 選択中の建物の全写真（新しい順）
let constructionFilteredPhotos = []; // タブで絞り込んだ写真
let constructionCurrentCategory = "all";
let constructionIndex = 0;
let constructionSlideTimer = null;

async function ensureConstructionStatusLoaded() {
  if (constructionDataLoaded) return;
  try {
    const text = await fetchSecureCsv("constructionStatus");
    constructionData = parseCSV(text).slice(1); // ヘッダー行を除く
    constructionDataLoaded = true;
  } catch (e) {
    console.error("工事の状況データの取得に失敗しました：", e);
    constructionData = [];
  }
}

async function loadConstructionStatus(buildingName) {
  await ensureConstructionStatusLoaded();

  const rows = constructionData.filter((c) => c[0] === buildingName);

  const titleEl = document.getElementById("constructionProjectTitle");
  if (titleEl) {
    titleEl.textContent = rows.length > 0 ? rows[0][1] : buildingName;
  }

  // 新しい撮影日が上に来るように並べ替える
  constructionAllPhotos = rows
    .map((c) => ({
      date: c[2] || "",
      phase: c[3] || "",
      category: c[4] || "",
      url: toEmbeddablePdfImageUrl(c[5] || "")
    }))
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));

  constructionCurrentCategory = "all";
  document.querySelectorAll(".construction-tab").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.category === "all");
  });

  renderConstructionList();
}

function filterConstructionTab(category) {
  constructionCurrentCategory = category;

  document.querySelectorAll(".construction-tab").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.category === category);
  });

  renderConstructionList();
}

function renderConstructionList() {
  constructionFilteredPhotos =
    constructionCurrentCategory === "all"
      ? constructionAllPhotos
      : constructionAllPhotos.filter(
          (p) => p.category === constructionCurrentCategory
        );

  const listEl = document.getElementById("constructionList");
  if (listEl) {
    if (constructionFilteredPhotos.length === 0) {
      listEl.innerHTML =
        constructionCurrentCategory === "スケジュール"
          ? '<p class="construction-empty-schedule">スケジュールは登録されていません。</p>'
          : '<p style="padding:16px;color:#999;">該当する写真がありません。</p>';
    } else {
      // 撮影日ごとにグループ化する
      const groups = [];
      const groupMap = {};
      constructionFilteredPhotos.forEach((p, idx) => {
        if (!groupMap[p.date]) {
          groupMap[p.date] = [];
          groups.push(p.date);
        }
        groupMap[p.date].push(idx);
      });

      listEl.innerHTML = groups
        .map((date) => {
          const dateLabel = formatConstructionDate(date);
          const thumbs = groupMap[date]
            .map(
              (idx) => `
              <img src="${constructionFilteredPhotos[idx].url}"
                   onclick="showConstruction(${idx})"
                   onerror="this.style.display='none'">
            `
            )
            .join("");
          return `
            <div class="construction-date-group">
              <div class="construction-date-label">${dateLabel}</div>
              <div class="construction-thumbs">${thumbs}</div>
            </div>
          `;
        })
        .join("");
    }
  }

  showConstruction(0);
}

// 「2026/01/20」→「2026年<br>01月20日」のような表示用に整形する
function formatConstructionDate(date) {
  const parts = String(date).split(/[\/\-]/);
  if (parts.length === 3) {
    return `${parts[0]}年<br>${parts[1]}月${parts[2]}日`;
  }
  return date;
}

function showConstruction(index) {
  if (constructionFilteredPhotos.length === 0) {
    constructionIndex = 0;
    setText("constructionDate", "-");
    setText("constructionPhase", "-");
    const img = document.getElementById("constructionMainImage");
    if (img) img.src = "";
    return;
  }

  constructionIndex =
    ((index % constructionFilteredPhotos.length) +
      constructionFilteredPhotos.length) %
    constructionFilteredPhotos.length;

  const photo = constructionFilteredPhotos[constructionIndex];

  const img = document.getElementById("constructionMainImage");
  if (img) {
    img.style.display = "";
    img.src = photo.url;
  }

  setText("constructionDate", photo.date || "-");
  setText("constructionPhase", photo.phase || "-");
}

function setText(id, text) {
  const el = document.getElementById(id);
  if (el) el.innerHTML = text;
}

function nextConstruction() {
  showConstruction(constructionIndex + 1);
}

function prevConstruction() {
  showConstruction(constructionIndex - 1);
}

function toggleConstructionSlide() {
  if (constructionSlideTimer) {
    clearInterval(constructionSlideTimer);
    constructionSlideTimer = null;
    return;
  }
  constructionSlideTimer = setInterval(nextConstruction, 3000);
}

function openConstructionImage() {
  if (constructionFilteredPhotos.length === 0) return;

  const modal = document.getElementById("imageModal");
  const modalImg = document.getElementById("modalImage");
  if (!modal || !modalImg) return;

  modal.style.display = "block";
  modalImg.src = constructionFilteredPhotos[constructionIndex].url;
}

function scrollConstructionList(direction) {
  const listEl = document.getElementById("constructionList");
  if (listEl) listEl.scrollBy({ top: direction * 220, behavior: "smooth" });
}

// GoogleドライブのPDF/画像共有リンクを、<img>タグでそのまま表示できる形式に変換する
function toEmbeddablePdfImageUrl(url) {
  const match = url.match(/drive\.google\.com\/file\/d\/([^/]+)/);
  if (match) {
    return `https://drive.google.com/thumbnail?id=${match[1]}&sz=w1000`;
  }
  return url;
}

function hideAllPages() {
  document.querySelectorAll(".page").forEach((page) => {
    page.classList.remove("active");
    page.scrollTop = 0;
  });

  window.scrollTo(0, 0);
}

function openNotice(title, date, time, body) {
  showPage("noticeDetailPage");

  document.getElementById("detailTitle").textContent = title;
  document.getElementById("detailDate").textContent = time
    ? `${date} ${time}`
    : date;
  const detailBody = document.getElementById("detailBody");
  detailBody.textContent = body;
  detailBody.style.whiteSpace = "pre-wrap";
}

function backNoticeList() {
  showPage("noticeListPage");
}

function setNoticeMenuLoading(isLoading) {
  const button = document.getElementById("bottomNoticeMenuButton");
  if (!button) return;

  const icon = button.querySelector(".icon-wrap > .material-icons");
  const label = button.querySelector(":scope > span:last-child");

  if (isLoading) {
    button.onclick = () => showPage("inquiry");

    if (icon) {
      icon.textContent = "mail";
    }

    if (label) {
      label.textContent = "お問い合わせ";
    }

    return;
  }

  button.onclick = () => showPage("noticeListPage");

  if (icon) {
    icon.textContent = "campaign";
  }

  if (label) {
    label.textContent = "お知らせ";
  }
}

function loadNoticeCount(count) {
  const badgeIds = ["noticeCount", "noticeCountHome"];

  badgeIds.forEach((id) => {
    const badge = document.getElementById(id);
    if (!badge) return;

    if (count > 0) {
      badge.style.display = "flex";
      badge.textContent = count;
    } else {
      badge.style.display = "none";
    }
  });
}

function calcOccupancyRate(total, occupied) {
  const totalNum = parseInt(total, 10);
  const occupiedNum = parseInt(occupied, 10);

  if (
    Number.isNaN(totalNum) ||
    totalNum <= 0 ||
    Number.isNaN(occupiedNum)
  ) {
    return "0%";
  }

  const rate = (occupiedNum / totalNum) * 100;

  return rate.toFixed(1).replace(/\.0$/, "") + "%";
}

// お知らせの既読状態をFirestoreから読み込む（アカウント単位で共有される）
async function loadReadNotices(uid) {
  try {
    const doc = await db.collection("readNotices").doc(uid).get();
    readNotices =
      doc.exists && Array.isArray(doc.data().ids) ? doc.data().ids : [];
  } catch (e) {
    console.error("既読情報の取得に失敗しました:", e);
    readNotices = [];
  }
}

// お知らせを既読にする（Firestoreに保存し、他の端末にも反映される）
async function markNoticeAsRead(id) {
  if (readNotices.includes(id)) return;

  readNotices.push(id);

  if (!currentUserUid) return;

  try {
    await db
      .collection("readNotices")
      .doc(currentUserUid)
      .set({ ids: readNotices });
  } catch (e) {
    console.error("既読情報の保存に失敗しました:", e);
  }
}

function getNoticeYear(date) {
  const yearMatch = String(date || "").match(/(?:^|\D)(\d{4})(?=\D|$)/);
  if (yearMatch) return Number(yearMatch[1]);

  const parsedDate = new Date(date);
  return Number.isNaN(parsedDate.getTime()) ? null : parsedDate.getFullYear();
}

function getNoticeYearBounds() {
  const availableYears = allNoticeRows
    .map((cols) => getNoticeYear(cols[4]))
    .filter((year) => year !== null);
  const thisYear = new Date().getFullYear();

  return {
    minYear: Math.min(thisYear - 1, ...availableYears),
    maxYear: Math.max(thisYear, ...availableYears)
  };
}

function renderNoticeYearControls() {
  const yearEl = document.getElementById("noticeYear");
  const prevButton = document.getElementById("prevNoticeYearBtn");
  const nextButton = document.getElementById("nextNoticeYearBtn");
  const yearGrid = document.getElementById("noticeYearPickerGrid");
  if (!yearEl || !prevButton || !nextButton || !yearGrid) return;

  const { minYear, maxYear } = getNoticeYearBounds();
  currentNoticeYear = Math.max(minYear, Math.min(currentNoticeYear, maxYear));

  yearEl.textContent = `${currentNoticeYear}年`;
  prevButton.disabled = currentNoticeYear <= minYear;
  nextButton.disabled = currentNoticeYear >= maxYear;

  let html = "";
  for (let year = minYear; year <= maxYear; year++) {
    const selected = year === currentNoticeYear;
    html += `<button type="button" class="year-picker-option${
      selected ? " selected" : ""
    }" ${selected ? 'aria-current="true"' : ""} onclick="selectNoticeYear(${year})">${year}年</button>`;
  }
  yearGrid.innerHTML = html;
}

// ===== ホーム：最新のお知らせ5件 =====
const NOTICE_NEW_PERIOD_MS = 30 * 24 * 60 * 60 * 1000;

function getNoticeTimestamp(cols) {
  const dateText = String(cols[4] || "");
  const timeText = String(cols[5] || "");
  const dateMatch = dateText.match(/(\d{4})[^\d]?(\d{1,2})[^\d]?(\d{1,2})/);
  const timeMatch = timeText.match(/(\d{1,2}):(\d{2})/);

  if (!dateMatch) return 0;

  return new Date(
    Number(dateMatch[1]),
    Number(dateMatch[2]) - 1,
    Number(dateMatch[3]),
    timeMatch ? Number(timeMatch[1]) : 0,
    timeMatch ? Number(timeMatch[2]) : 0
  ).getTime();
}

function isNoticeNew(cols) {
  const timestamp = getNoticeTimestamp(cols);

  if (!timestamp) return false;

  const age = Date.now() - timestamp;

  return age >= 0 && age <= NOTICE_NEW_PERIOD_MS;
}

function renderHomeNotices() {
  const list = document.getElementById("homeNoticeList");
  if (!list) return;

  const latestRows = allNoticeRows
    .slice()
    .sort((a, b) => getNoticeTimestamp(b) - getNoticeTimestamp(a))
    .slice(0, 5);

  list.replaceChildren();

  if (!latestRows.length) {
    list.textContent = "お知らせはありません。";
    return;
  }

  latestRows.forEach((cols) => {
    const id = cols[0];
    const date = cols[4] || "";
    const time = (cols[5] || "").replace(/^(\d{1,2}:\d{2}):\d{2}$/, "$1");
    const title = cols[1] || "";
    const body = cols[2] || "";
    const file = (cols[6] || "").replace(/[\u3000\u200B\uFEFF]/g, " ").trim();
    const normalizedFile = file.toLowerCase();
    const isLink = !!file && (normalizedFile.startsWith("http") || normalizedFile.startsWith("www."));
    const linkHref = normalizedFile.startsWith("www.")
      ? toDirectPdfUrl("https://" + file)
      : toDirectPdfUrl(file);

    const item = document.createElement("button");
    item.type = "button";
    item.className = "home-notice-item";

    const dateElement = document.createElement("span");
   dateElement.className = "home-notice-date";
dateElement.textContent = date + (time ? " " + time : "");

if (isLink) {
  const pdfIcon = document.createElement("span");
  pdfIcon.className = "material-icons notice-pdf-icon";
  pdfIcon.textContent = "picture_as_pdf";
  dateElement.append(" ", pdfIcon);
}

if (isNoticeNew(cols) && !readNotices.includes(id)) {
      const badge = document.createElement("span");
      badge.className = "home-notice-new";
      badge.textContent = "新着";
      dateElement.append(" ", badge);
    }

    const titleElement = document.createElement("span");
    titleElement.className = "home-notice-title";
    titleElement.textContent = title;

    item.append(dateElement, titleElement);
    item.addEventListener("click", async () => {
      if (!readNotices.includes(id)) {
        await markNoticeAsRead(id);
        loadNotices();
      }

      if (isLink) {
        window.open(linkHref, "_blank", "noopener");
      } else {
        openNotice(title, date, time, body, file);
      }
    });

    list.appendChild(item);
  });
}
function renderNoticeList() {
  const list = document.getElementById("noticeList");
  if (!list) return;

  renderNoticeYearControls();
  const visibleRows = allNoticeRows.filter((cols) => {
    const year = getNoticeYear(cols[4]);
    return (
      year === currentNoticeYear ||
      (year === null && currentNoticeYear === new Date().getFullYear())
    );
  });

  list.innerHTML = "";
  if (visibleRows.length === 0) {
    list.textContent = "この年のお知らせはありません。";
    return;
  }

  visibleRows.forEach((cols) => {
    const id = cols[0];
    const date = cols[4] || "";
    // 「11:30:00」のように秒まで含まれている場合は、秒を切り落として「11:30」にする
    const time = (cols[5] || "").replace(/^(\d{1,2}:\d{2}):\d{2}$/, "$1");
    const title = cols[1] || "";
    const body = cols[2] || "";
    // 全角スペースや見えない文字が混ざっていても判定できるよう正規化する
    // G列（7列目・PDF・その他画像）がリンクの列
    const file = (cols[6] || "").replace(/[\u3000\u200B\uFEFF]/g, " ").trim();

    const isNew = isNoticeNew(cols) && !readNotices.includes(id);
    const normalizedFile = file.toLowerCase();
    const isLink =
      !!file &&
      (normalizedFile.startsWith("http") || normalizedFile.startsWith("www."));
    const linkHref = normalizedFile.startsWith("www.")
      ? toDirectPdfUrl(`https://${file}`)
      : toDirectPdfUrl(file);

    const item = document.createElement("div");
    item.className = "notice-item";

    const dateElement = document.createElement("div");
    dateElement.className = "notice-date";
    dateElement.textContent = `${date}${time ? " " + time : ""}`;

    if (isLink) {
      const pdfIcon = document.createElement("span");
      pdfIcon.className = "material-icons notice-pdf-icon";
      pdfIcon.textContent = "picture_as_pdf";
      dateElement.append(" ", pdfIcon);
    }

    if (isNew) {
      const newBadge = document.createElement("span");
      newBadge.className = "new-badge";
      newBadge.textContent = "新着";
      dateElement.append(" ", newBadge);
    }

    const titleElement = document.createElement("div");
    titleElement.className = "notice-title";
    let titleLink = null;

    if (isLink) {
      titleLink = document.createElement("a");
      titleLink.href = linkHref;
      titleLink.target = "_blank";
      titleLink.rel = "noopener";
      titleLink.className = "notice-title-link";
      titleLink.textContent = title;
      titleElement.appendChild(titleLink);
    } else {
      titleElement.textContent = title;
    }

    item.append(dateElement, titleElement);

    if (isLink) {
      titleLink.addEventListener("click", (event) => {
        event.stopPropagation();

        if (!readNotices.includes(id)) {
          markNoticeAsRead(id).then(loadNotices);
        }
      });
    }

    item.onclick = async () => {
      if (!readNotices.includes(id)) {
        await markNoticeAsRead(id);
        loadNotices();
      }

      if (isLink) {
        window.open(linkHref, "_blank", "noopener");
      } else {
        openNotice(title, date, time, body, file);
      }
    };

    list.appendChild(item);
  });
}

function renderNoticeListWithLoading() {
  const overlay = document.getElementById("loadingOverlay");
  if (overlay) overlay.style.display = "flex";

  setTimeout(() => {
    try {
      renderNoticeList();
    } catch (e) {
      console.error(e);
    } finally {
      if (overlay) overlay.style.display = "none";
    }
  }, 500);
}

document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  closeReceiptYearPicker();
  closeIncomeYearPicker();
  closeNoticeYearPicker();
  closeMonthPicker();
});

function changeNoticeYear(diff) {
  const { minYear, maxYear } = getNoticeYearBounds();
  const nextYear = currentNoticeYear + diff;
  if (nextYear < minYear || nextYear > maxYear) return;

  currentNoticeYear = nextYear;
  renderNoticeListWithLoading();
}

function selectNoticeYear(year) {
  const { minYear, maxYear } = getNoticeYearBounds();
  if (!Number.isInteger(year) || year < minYear || year > maxYear) return;

  currentNoticeYear = year;
  closeNoticeYearPicker();
  renderNoticeListWithLoading();
}

async function loadNotices() {
  if (noticeInitialLoadPending) {
    setNoticeMenuLoading(true);
  }  
  // 通信が30秒を超えても、前回の取得結果が新しい表示を上書きしないようにする
  if (noticeLoading) return;

  const list = document.getElementById("noticeList");
  if (!list) return;

  renderNoticeYearControls();
  noticeLoading = true;

  // すでに表示中の内容は、更新失敗時にも消さない
  if (!list.children.length && !allNoticeRows.length) {
    list.textContent = "読み込み中...";
  }

  try {
    const text = await fetchSecureCsv("notices");

    const parsedRows = parseCSV(text);
    // APIのエラー文やHTMLをお知らせCSVとして表示・件数計上しない
    if (!parsedRows.length || parsedRows[0].length < 7) {
      throw new Error("お知らせデータの形式が正しくありません。");
    }

    const rows = parsedRows
      .slice(1)
      .filter((cols) => cols.some((value) => String(value).trim() !== ""))
      .reverse();
    allNoticeRows = rows;

    if (!noticeYearInitialized) {
  const availableYears = allNoticeRows
    .map((cols) => getNoticeYear(cols[4]))
    .filter((year) => year !== null);

  if (availableYears.length > 0) {
    currentNoticeYear = Math.max(...availableYears);
  } else {
    currentNoticeYear = new Date().getFullYear();
  }

  noticeYearInitialized = true;
}

    const unreadCount = rows.filter((cols) => {
  const id = cols[0];
  return isNoticeNew(cols) && !readNotices.includes(id);
}).length;
    
    loadNoticeCount(unreadCount);
    renderNoticeList();
    renderHomeNotices();
  } catch (e) {
    console.error(e);
    if (!list.children.length) list.textContent = "読み込みに失敗しました。";
  } finally {
    noticeLoading = false;

    if (noticeInitialLoadPending) {
      noticeInitialLoadPending = false;
      setNoticeMenuLoading(false);
    }
  }
}

let currentPhotoBuilding = "";

function openPhotoMenu(buildingName) {
  if (buildingName) currentPhotoBuilding = buildingName;
  const menu = document.getElementById("photo-menu");
  if (menu) menu.style.display = "flex";
}

function closePhotoMenu() {
  const menu = document.getElementById("photo-menu");
  if (menu) menu.style.display = "none";
}

function openPhotoBuildingMenu() {
  const menu = document.getElementById("photo-building-menu");
  if (menu) menu.style.display = "flex";
}

function closePhotoBuildingMenu() {
  const menu = document.getElementById("photo-building-menu");
  if (menu) menu.style.display = "none";
}

function openBuildingPanorama() {
  const buildingKeys = {
    "小松住宅": "komatsu-housing",
    "ルミナス・スターズ": "luminous-stars"
  };

  const buildingKey = buildingKeys[currentPhotoBuilding];

  if (!buildingKey) {
    alert("この建物の360度パノラマURLが設定されていません。");
    return;
  }

  const url =
    `https://mpg023.github.io/OwnersPortal/panorama.html?building=${buildingKey}`;

  window.open(url, "_blank", "noopener,noreferrer");
}

// ===== 建物定期報告書：建物選択メニュー =====

// ===== 建物定期報告書：スプレッドシート連携 =====
//
// それぞれ、Googleスプレッドシートを「ファイル」→「共有」→「ウェブに公開」から
// CSV形式で発行したURLを貼り付けてください。すべてのシートに「建物名」列を用意し、
// 建物ごとにデータを絞り込んで表示します。
//
let inspectionDataLoaded = false;
let inspectionDataLoading = null;

let inspectionData = {
  basic: [],
  check: [],
  photo: [],
  sectionNote: [],
  summary: [],
  occupancy: [],
  cleaning: [],
  contract: [],
  reception: [],
  meeting: []
};

async function loadInspectionData() {
  if (inspectionDataLoaded) return;
  if (inspectionDataLoading) return inspectionDataLoading;

  inspectionDataLoading = (async function () {
    if (!INSPECTION_REPORT_API_URL) {
      throw new Error("建物定期報告書APIのURLをscript.jsに設定してください。");
    }

    const idToken = auth.currentUser
      ? await auth.currentUser.getIdToken()
      : null;
    if (!idToken) {
      throw new Error("ログインしていません。再度ログインしてください。");
    }

    const response = await fetch(INSPECTION_REPORT_API_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ action: "list", idToken }),
      cache: "no-store"
    });
    const responseText = await response.text();
    let result;

    try {
      result = JSON.parse(responseText);
    } catch {
      throw new Error(
        `建物定期報告書APIがJSON以外の応答を返しました（HTTP ${response.status}）。`
      );
    }

    if (!response.ok || !result || result.ok !== true || !result.data) {
      throw new Error(
        result?.message || "建物定期報告書を取得できませんでした。"
      );
    }

    const requiredData = [
      "basic",
      "check",
      "photo",
      "sectionNote",
      "summary",
      "occupancy",
      "cleaning",
      "contract",
      "reception",
      "meeting"
    ];
    requiredData.forEach((key) => {
      if (!Array.isArray(result.data[key])) {
        throw new Error(`建物定期報告書APIの「${key}」データがありません。`);
      }
    });

    inspectionData = result.data;
    inspectionDataLoaded = true;
  })();

  try {
    await inspectionDataLoading;
  } finally {
    inspectionDataLoading = null;
  }
}

function inspectionJudgeClass(mark) {
  if (mark === "△") return "warn";
  if (mark === "×") return "bad";
  return "good";
}

function inspectionRankClass(rank) {
  if (rank === "要注意") return "rank-warn";
  if (rank === "要修繕") return "rank-bad";
  return "rank-good";
}

function setInspectionText(id, value) {
  const el = document.getElementById(id);
  if (el) el.textContent = value || "";
}

function setInspectionValue(id, value) {
  const el = document.getElementById(id);
  if (el) el.value = value || "";
}

function inspectionBuildingMatches(row, buildingName) {
  return String(row[0] || "").trim() === String(buildingName || "").trim();
}

async function showInspectionFor(buildingName) {
  const content = document.getElementById("inspectionContent");
  const placeholder = document.getElementById("inspectionPlaceholder");
  if (!content || !placeholder) return;

  placeholder.textContent = "建物定期報告書を読み込んでいます。";
  placeholder.style.display = "block";
  content.style.display = "none";

  try {
    await loadInspectionData();
  } catch (error) {
    console.error("建物定期報告書の読み込みに失敗しました。", error);
    placeholder.textContent =
      error.message || "建物定期報告書を読み込めませんでした。";
    return;
  }

  const basicRow = inspectionData.basic.find((row) =>
    inspectionBuildingMatches(row, buildingName)
  );

  if (!basicRow) {
    placeholder.textContent = "この建物の報告書データがありません。";
    return;
  }

  placeholder.style.display = "none";
  content.style.display = "block";

  renderInspectionReport(buildingName, basicRow);
}

function renderInspectionReport(buildingName, basicRow) {
  // 基本情報

  const [
    ,
    owner,
    office,
    staff,
    checkDate,
    buildingCode,
    completionDate,
    contract,
    photoUrl,
    reportPdfUrl
  ] = basicRow;

  setInspectionText("inspectionBuildingName", buildingName);
  setInspectionText("inspectionCheckDate", checkDate);
  setInspectionText("reportOwner", owner);
  setInspectionText("reportOffice", office);
  setInspectionText("reportStaff", staff);
  setInspectionText("reportInspectionDate", checkDate);
  setInspectionText("reportBuildingCode", buildingCode);
  setInspectionText("reportCompletionDate", completionDate);
  setInspectionText("reportContract", contract);
  setInspectionText("inspectionSignedStaff", staff);
  setInspectionText("inspectionSignedDate", checkDate);

  const photoEl = document.getElementById("inspectionMainPhoto");
  if (photoEl) {
    if (photoUrl && photoUrl.trim()) {
      photoEl.style.display = "";
      photoEl.src = photoUrl.trim();
    } else {
      photoEl.removeAttribute("src");
      photoEl.style.display = "none";
    }
  }

  // 「PDFダウンロード」ボタン：ブラウザ標準のPDFビューアでそのまま開けるよう、
  // アプリ内モーダル（iframe）は使わず、直接PDFのURLへ新規タブで飛ばす
  const pdfLink = document.getElementById("inspectionPdfLink");
  if (pdfLink) {
    if (reportPdfUrl && reportPdfUrl.trim()) {
      pdfLink.href = toDirectPdfUrl(reportPdfUrl.trim());
      pdfLink.style.display = "";
    } else {
      pdfLink.removeAttribute("href");
      pdfLink.style.display = "none";
    }
  }

  // 点検項目（点検1：外壁・屋根・基礎／共用部点検／設備点検）

  renderInspectionCheckTable(
    buildingName,
    "外壁・屋根・基礎",
    "checkTableWall"
  );
  renderInspectionCheckTable(buildingName, "共用部点検", "checkTableCommon");
  renderInspectionCheckTable(buildingName, "設備点検", "checkTableFacility");

  // 点検写真（小さい写真カード＋点検2の大きい写真ギャラリー）

  renderInspectionPhotoGrid(buildingName, "外壁・屋根・基礎", "photoGridWall");
  renderInspectionPhotoGrid(buildingName, "共用部点検", "photoGridCommon");
  renderInspectionPhotoGrid(buildingName, "設備点検", "photoGridFacility");
  renderInspectionGallery(buildingName, "点検写真", "inspectionGallery");

  // セクション所見（共用部点検／設備点検）

  const commonNote = inspectionData.sectionNote.find(
    (row) =>
      inspectionBuildingMatches(row, buildingName) &&
      row[1] === "共用部点検"
  );
  setInspectionValue("inspectionComment1", commonNote ? commonNote[2] : "");

  const facilityNote = inspectionData.sectionNote.find(
    (row) =>
      inspectionBuildingMatches(row, buildingName) &&
      row[1] === "設備点検"
  );
  setInspectionValue("inspectionComment2", facilityNote ? facilityNote[2] : "");

  // 総合判定（点検2タブ）

  const summaryRow = inspectionData.summary.find((row) =>
    inspectionBuildingMatches(row, buildingName)
  );

  const [
    ,
    rank,
    urgent,
    recommend,
    nextDate,
    staffComment,
    ownerComment
  ] = summaryRow || [];

  const rankClass = inspectionRankClass(rank);
  const rankEl = document.getElementById("summaryRank");
  if (rankEl) {
    rankEl.textContent = rank || "";
    rankEl.className = rank ? rankClass : "";
  }
  const coverRankEl = document.getElementById("coverSummaryRank");
  if (coverRankEl) {
    coverRankEl.textContent = rank || "";
    coverRankEl.className = rank ? rankClass : "";
  }

  setInspectionText("coverSummaryText", ownerComment || staffComment);
  setInspectionText("summaryUrgent", urgent);
  setInspectionText("summaryRecommend", recommend);
  setInspectionText("summaryNextDate", nextDate);
  setInspectionValue("staffComment", staffComment);
  setInspectionValue("ownerComment", ownerComment);

  // ご入居状況

  renderInspectionOccupancyTable(buildingName);
  renderInspectionDataTable(
    buildingName,
    "cleaning",
    "inspectionCleaningBody",
    [1, 2, 3, 4, 5],
    6
  );
  renderInspectionDataTable(
    buildingName,
    "contract",
    "inspectionContractBody",
    [1, 2, 3, 4, 5, 6, 7]
  );
  renderInspectionDataTable(
    buildingName,
    "reception",
    "inspectionReceptionBody",
    [1, 2, 3, 4, 5, 6]
  );
  renderInspectionDataTable(
    buildingName,
    "meeting",
    "inspectionMeetingBody",
    [1, 2, 3, 4, 5, 6]
  );
}

function renderInspectionCheckTable(buildingName, sectionName, tbodyId) {
  const tbody = document.getElementById(tbodyId);
  if (!tbody) return;

  const rows = inspectionData.check.filter(
    (row) =>
      inspectionBuildingMatches(row, buildingName) &&
      row[1] === sectionName
  );

  tbody.innerHTML = "";

  if (rows.length === 0) {
    tbody.innerHTML =
      '<tr><td colspan="3" style="text-align:center">該当データがありません</td></tr>';
    return;
  }

  rows.forEach((c) => {
    const item = c[2] || "";
    const mark = c[3] || "";
    const comment = c[4] || "";

    const row = document.createElement("tr");
    const itemCell = document.createElement("td");
    itemCell.textContent = item;
    const markCell = document.createElement("td");
    markCell.className = inspectionJudgeClass(mark);
    markCell.textContent = mark;
    const commentCell = document.createElement("td");
    commentCell.textContent = comment;
    row.append(itemCell, markCell, commentCell);
    tbody.appendChild(row);
  });
}

function renderInspectionPhotoGrid(buildingName, sectionName, containerId) {
  const container = document.getElementById(containerId);
  if (!container) return;

  const rows = inspectionData.photo.filter(
    (row) =>
      inspectionBuildingMatches(row, buildingName) &&
      row[1] === sectionName
  );

  container.innerHTML = "";

  rows.forEach((c) => {
    const caption = c[2] || "";
    const photoUrl = c[4] || "";

    const card = document.createElement("div");
    card.className = "inspection-photo-card";
    const image = document.createElement("img");
    image.src = photoUrl;
    image.alt = caption;
    image.onerror = () => { image.style.display = "none"; };
    const captionEl = document.createElement("div");
    captionEl.textContent = caption;
    card.append(image, captionEl);
    container.appendChild(card);
  });
}

function renderInspectionGallery(buildingName, sectionName, containerId) {
  const container = document.getElementById(containerId);
  if (!container) return;

  const rows = inspectionData.photo.filter(
    (row) =>
      inspectionBuildingMatches(row, buildingName) &&
      row[1] === sectionName
  );

  container.innerHTML = "";

  rows.forEach((c) => {
    const caption = c[2] || "";
    const comment = c[3] || "";
    const photoUrl = c[4] || "";

    const item = document.createElement("div");
    item.className = "gallery-item";
    const image = document.createElement("img");
    image.src = photoUrl;
    image.alt = caption;
    image.addEventListener("click", () => openInspectionImage(image.src));
    image.onerror = () => { image.style.display = "none"; };
    const title = document.createElement("div");
    title.className = "gallery-title";
    title.textContent = caption;
    const commentEl = document.createElement("div");
    commentEl.className = "gallery-comment";
    commentEl.textContent = comment;
    item.append(image, title, commentEl);
    container.appendChild(item);
  });
}

function renderInspectionDataTable(
  buildingName,
  dataKey,
  tbodyId,
  columnIndexes,
  photoColumnIndex = null
) {
  const tbody = document.getElementById(tbodyId);
  if (!tbody) return;

  const rows = inspectionData[dataKey].filter((row) =>
    inspectionBuildingMatches(row, buildingName)
  );
  tbody.replaceChildren();

  if (rows.length === 0) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = columnIndexes.length + (photoColumnIndex === null ? 0 : 1);
    cell.textContent = "該当データがありません";
    cell.style.textAlign = "center";
    row.appendChild(cell);
    tbody.appendChild(row);
    return;
  }

  rows.forEach((dataRow) => {
    const row = document.createElement("tr");
    columnIndexes.forEach((columnIndex) => {
      const cell = document.createElement("td");
      cell.textContent = dataRow[columnIndex] || "";
      row.appendChild(cell);
    });

    if (photoColumnIndex !== null) {
      const cell = document.createElement("td");
      const photoUrl = dataRow[photoColumnIndex];
      if (photoUrl) {
        const link = document.createElement("a");
        link.href = toEmbeddablePdfImageUrl(photoUrl);
        link.target = "_blank";
        link.rel = "noopener";
        link.textContent = "写真を見る";
        cell.appendChild(link);
      }
      row.appendChild(cell);
    }

    tbody.appendChild(row);
  });
}

function renderInspectionOccupancyTable(buildingName) {
  renderInspectionDataTable(
    buildingName,
    "occupancy",
    "occupancyTableBody",
    [1, 2, 3, 4, 5, 6, 7, 8]
  );
}

// 建物定期報告書：過去履歴（未実装のため仮の動作）
function openInspectionHistory() {
  alert("過去履歴は準備中です。");
}

const INSPECTION_GROUP_IDS = {
  cover: "inspectionGroupCover",
  check1: "inspectionGroupCheck1",
  check2: "inspectionGroupCheck2",
  cleaning: "inspectionGroupCleaning",
  occupancy: "inspectionGroupOccupancy",
  contract: "inspectionGroupContract",
  reception: "inspectionGroupReception",
  meeting: "inspectionGroupMeeting"
};

function showInspectionTab(tabKey, btnEl) {
  Object.values(INSPECTION_GROUP_IDS).forEach((groupId) => {
    const groupEl = document.getElementById(groupId);
    if (groupEl) groupEl.style.display = "none";
  });

  const targetId = INSPECTION_GROUP_IDS[tabKey];
  const targetEl = targetId ? document.getElementById(targetId) : null;
  if (targetEl) targetEl.style.display = "block";

  document.querySelectorAll(".inspection-tab").forEach((tab) => {
    tab.classList.remove("active");
  });

  if (btnEl) btnEl.classList.add("active");
}

function openInspectionMenu() {
  const menu = document.getElementById("inspection-menu");
  if (menu) menu.style.display = "flex";
}

function closeInspectionMenu() {
  const menu = document.getElementById("inspection-menu");
  if (menu) menu.style.display = "none";
}

// ===== 修繕工事の状況：建物選択メニュー =====

function openRepairMenu() {
  const menu = document.getElementById("repair-menu");
  if (menu) menu.style.display = "flex";
}

function closeRepairMenu() {
  const menu = document.getElementById("repair-menu");
  if (menu) menu.style.display = "none";
}

// ===== お支払いの状況：選択メニュー =====

function openPaymentMenu() {
  const menu = document.getElementById("payment-menu");
  if (menu) menu.style.display = "flex";
}

function closePaymentMenu() {
  const menu = document.getElementById("payment-menu");
  if (menu) menu.style.display = "none";
}

// ===== 建物に関する書類（修繕工事の状況／申請書類・図面等） =====

let currentDocBuilding = "";

function openDocumentMenu(buildingName) {
  currentDocBuilding = buildingName;

  const menu = document.getElementById("document-menu");
  if (menu) menu.style.display = "flex";
}

function closeDocumentMenu() {
  const menu = document.getElementById("document-menu");
  if (menu) menu.style.display = "none";
}

// 「建物に関する申請書類・図面等」はGoogleスプレッドシートから読み込みます。
//
// 【スプレッドシートの作り方】
// 1列目：建物名（例：ルミナス・スターズ）※物件一覧の建物名と完全に一致させてください
// 2列目：カテゴリ（例：確認申請 / 竣工関連書類）※同じカテゴリの行は自動でグループ表示されます
// 3列目：書類名（例：確認申請書）
// 4列目：PDFのリンク（Googleドライブ等にPDFを保存し、「リンクを知っている全員が閲覧可」の
//        共有リンクを貼り付けてください）
// 5列目：掲載日（例：2026年3月29日）
// 6列目：改定日（例：2026年3月29日）
//
// シート作成後は、認証付きAPI（SECURE_API_URL, type=documents）経由で取得します。
// この画面にPDFを追加したい場合、スプレッドシートに行を追加するだけでOKです。

// 「募集状況」（部屋No./駐車場CD・入居者名・家賃など）もGoogleスプレッドシートから読み込みます。
//
// 【スプレッドシートの作り方】
// 1列目：建物名（例：ルミナス・スターズ / 小松住宅）※物件一覧の建物名と完全に一致させてください
// 2列目：種別（「住居」または「駐車場」のどちらか）
// 3列目：部屋No. または 駐車場CD（例：01010 / 001）
// 4列目：募集状況（例：ご入居済 / 募集中 / お申込 / ご契約済 / 入居手続中）
// 5列目：入居日（例：2026/03/01。無ければ「-」でも可）
// 6列目：募集時の家賃・駐車料（例：64,500円 / 無料）
// 7列目：入居者名（例：*****。個人名をそのまま載せないようご注意ください）
// 8列目：備考（任意。不動産掲載ページのURLを入れるとサイト名付きリンクとして表示されます）
//
// シート作成後、「ファイル」→「共有」→「ウェブに公開」からCSV形式のリンクを発行し、
// 下記のスプレッドシートは、認証付きAPI（SECURE_API_URL, type=recruit）経由で取得します。

let recruitStatusData = [];
let recruitStatusLoaded = false;

async function ensureRecruitLoaded() {
  if (recruitStatusLoaded) return;
  try {
    const text = await fetchSecureCsv("recruit");
    recruitStatusData = parseCSV(text).slice(1); // ヘッダー行を除く
    recruitStatusLoaded = true;
  } catch (e) {
    console.error("募集状況データの取得に失敗しました：", e);
    recruitStatusData = [];
  }
}

async function loadRecruitStatus(buildingName) {
  await ensureRecruitLoaded();
  renderRecruitStatusTables(buildingName);
}

function renderRecruitStatusTables(buildingName) {
  const rows = recruitStatusData.filter((c) => c[0] === buildingName);

  const housingRows = rows.filter((c) => c[1] === "住居");
  const parkingRows = rows.filter((c) => c[1] === "駐車場");

  const prefix = buildingName === "小松住宅" ? "komatsu" : "building";

  renderRecruitStatusTable(`${prefix}-housing-table`, housingRows);
  renderRecruitStatusTable(`${prefix}-parking-table`, parkingRows);
}

function renderRecruitStatusTable(tbodyId, rows) {
  const tbody = document.getElementById(tbodyId);
  if (!tbody) return;

  if (rows.length === 0) {
    tbody.innerHTML =
      '<tr class="status-empty-row"><td colspan="6" style="text-align:center">該当データがありません</td></tr>';
    return;
  }

  tbody.innerHTML = "";
  const headers = Array.from(
    tbody.closest("table").querySelectorAll("thead th"),
    (header) => header.textContent.trim()
  );

  rows.forEach((c) => {
    // スプレッドシートから読み込んだ列データを分解
    const [, , roomOrPkgNo, status, moveInDate, price, tenantName, note] = c;
    const row = document.createElement("tr");

    const roomCell = document.createElement("td");
    roomCell.className = "status-room-title";
    roomCell.dataset.label = headers[0] || "";
    roomCell.textContent = roomOrPkgNo || "";
    row.appendChild(roomCell);

    [status, moveInDate, price, tenantName].forEach((value, index) => {
      const cell = document.createElement("td");
      cell.dataset.label = headers[index + 1] || "";
      const valueElement = document.createElement("span");
      valueElement.className = "status-cell-value";
      valueElement.textContent = value || "";
      cell.appendChild(valueElement);
      row.appendChild(cell);
    });

    const noteCell = document.createElement("td");
    noteCell.className = "status-note-cell";
    noteCell.dataset.label = headers[5] || "";
    const noteValue = document.createElement("span");
    noteValue.className = "status-cell-value";
    const listingLink = createRecruitListingLink(note);
    if (listingLink) {
      noteValue.appendChild(listingLink);
    } else {
      noteValue.textContent = note || "";
    }
    noteCell.appendChild(noteValue);
    row.appendChild(noteCell);

    tbody.appendChild(row);
  });
}

function createRecruitListingLink(note) {
  const value = String(note || "").trim();
  if (!value) return null;

  if (
    !/^https?:\/\//i.test(value) &&
    !/^(?:www\.)?[a-z0-9.-]+\.[a-z]{2,}(?::\d+)?(?:[/?#]|$)/i.test(value)
  ) {
    return null;
  }
  const urlText = /^https?:\/\//i.test(value) ? value : `https://${value}`;
  let url;
  try {
    url = new URL(urlText);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;

  const hostname = url.hostname.toLowerCase().replace(/^www\./, "");
  let label = `${hostname}の掲載ページを見る`;
  if (hostname === "homes.co.jp" || hostname.endsWith(".homes.co.jp")) {
    label = "ホームズ掲載ページを見る";
  } else if (hostname === "eheya.net" || hostname.endsWith(".eheya.net")) {
    label = "いい部屋ネット掲載ページを見る";
  } else if (hostname === "minimini.jp" || hostname.endsWith(".minimini.jp")) {
    label = "ミニミニ掲載ページを見る";
  }

  const link = document.createElement("a");
  link.href = url.href;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.className = "eheya-link";
  link.textContent = `● ${label}`;
  return link;
}


let documentsData = [];
let documentsLoaded = false;

async function ensureDocumentsLoaded() {
  if (documentsLoaded) return;
  try {
    const text = await fetchSecureCsv("documents");
    documentsData = parseCSV(text).slice(1);
    documentsLoaded = true;
  } catch (e) {
    console.error("書類データの取得に失敗しました：", e);
    documentsData = [];
  }
}

async function loadDocuments(buildingName) {
  const tbody = document.getElementById("documentList");
  const nameEl = document.getElementById("documentBuildingName");
  if (!tbody) return;

  if (nameEl) nameEl.textContent = buildingName;

  tbody.innerHTML = `<tr><td colspan="3">読み込み中...</td></tr>`;

  try {
    await ensureDocumentsLoaded();

    // 建物名で絞り込み、カテゴリごとにグループ化（シートの登場順を維持）
    const categories = [];
    const categoryMap = {};

    documentsData.forEach((c) => {
      const bName = (c[0] || "").trim();
      const category = (c[1] || "").trim();
      const title = (c[2] || "").trim();
      const pdfUrl = (c[3] || "").trim();
      const postedDate = (c[4] || "").trim();
      const updatedDate = (c[5] || "").trim();

      if (bName !== buildingName) return;
      if (!title || !pdfUrl) return;

      if (!categoryMap[category]) {
        categoryMap[category] = [];
        categories.push(category);
      }

      categoryMap[category].push({ title, pdfUrl, postedDate, updatedDate });
    });

    tbody.innerHTML = "";

    if (categories.length === 0) {
      tbody.innerHTML =
        '<tr><td colspan="3" class="document-empty">現在、登録されている書類はありません。</td></tr>';
      return;
    }

    categories.forEach((category) => {
      tbody.innerHTML += `
        <tr class="document-category-row">
          <td>${category}</td>
          <td>掲載日</td>
          <td>改定日</td>
        </tr>
      `;

      categoryMap[category].forEach((doc) => {
        tbody.innerHTML += `
          <tr>
            <td>
              <a class="document-link" href="javascript:void(0)" data-pdf-url="${
                doc.pdfUrl
              }" onclick="openPdfViewer(this.dataset.pdfUrl)">
                ${doc.title}
                <span class="material-icons">picture_as_pdf</span>
              </a>
            </td>
            <td>${doc.postedDate || "-"}</td>
            <td>${doc.updatedDate || "-"}</td>
          </tr>
        `;
      });
    });
  } catch (e) {
    console.error(e);
    tbody.innerHTML = '<tr><td colspan="3">読み込みに失敗しました。</td></tr>';
  }
}

// アフターサービス点検報告書（「建物に関する書類」と同じスプレッドシートの
// カテゴリ列が「アフターサービス点検報告書」の行だけを絞り込んで表示する）
async function loadAftercareDocuments(buildingName) {
  const tbody = document.getElementById("aftercareDocumentList");
  const nameEl = document.getElementById("aftercareBuildingName");
  if (!tbody) return;

  if (nameEl) nameEl.textContent = buildingName;

  tbody.innerHTML = `<tr><td colspan="3">読み込み中...</td></tr>`;

  try {
    await ensureDocumentsLoaded();

    const rows = documentsData
      .map((c) => ({
        bName: (c[0] || "").trim(),
        category: (c[1] || "").trim(),
        title: (c[2] || "").trim(),
        pdfUrl: (c[3] || "").trim(),
        postedDate: (c[4] || "").trim(),
        updatedDate: (c[5] || "").trim()
      }))
      .filter(
        (c) =>
          c.bName === buildingName &&
          c.category === "アフターサービス点検報告書" &&
          c.title &&
          c.pdfUrl
      );

    if (rows.length === 0) {
      tbody.innerHTML =
        '<tr><td colspan="3" class="document-empty">現在、登録されている書類はありません。</td></tr>';
      return;
    }

    tbody.innerHTML = rows
      .map(
        (doc) => `
          <tr>
            <td>
              <a class="document-link" href="javascript:void(0)" data-pdf-url="${
                doc.pdfUrl
              }" onclick="openPdfViewer(this.dataset.pdfUrl)">
                ${doc.title}
                <span class="material-icons">picture_as_pdf</span>
              </a>
            </td>
            <td>${doc.postedDate || "-"}</td>
            <td>${doc.updatedDate || "-"}</td>
          </tr>
        `
      )
      .join("");
  } catch (e) {
    console.error(e);
    tbody.innerHTML = '<tr><td colspan="3">読み込みに失敗しました。</td></tr>';
  }
}

let repairData = [];
let repairLoaded = false;

async function ensureRepairLoaded() {
  if (repairLoaded) return;
  try {
    const text = await fetchSecureCsv("repair");
    repairData = parseCSV(text).slice(1);
    repairLoaded = true;
  } catch (e) {
    console.error("修繕状況データの取得に失敗しました：", e);
    repairData = [];
  }
}

async function loadRepair(buildingName) {
  const tbody = document.getElementById("repairTable");
  if (!tbody) return;

  tbody.innerHTML = "";

  try {
    await ensureRepairLoaded();

    [...repairData].reverse().forEach((c) => {
      // 建物名が一致しないものは表示しない
      if (c[2] !== buildingName) return;

      tbody.innerHTML += `
<tr>
  <td>${c[2]}</td> <!-- 建物 -->
  <td>${c[3]}</td> <!-- 工事名 -->
  <td>${c[4]}</td> <!-- 部屋 -->
  <td>${c[5]}</td> <!-- オーナー様負担 -->
  <td>${c[6]}</td> <!-- 入居者様負担 -->
  <td>${c[7]}</td> <!-- 大東負担 -->
  <td>${c[8]}</td> <!-- 対応状況 -->
</tr>
`;
    });
  } catch (e) {
    console.error(e);
    tbody.innerHTML = `<tr><td colspan="7">読み込みに失敗しました。</td></tr>`;
  }
}

// ===== ホームのスライダー =====

let homeSlideIndex = 0;

function showHomeSlide(index) {
  const slidesEl = document.querySelector(".home-slider .slides");
  const slideEls = document.querySelectorAll(".home-slider .slide");
  const dotEls = document.querySelectorAll(".home-slider .dot");

  if (!slidesEl || slideEls.length === 0) return;

  homeSlideIndex = (index + slideEls.length) % slideEls.length;

  slidesEl.style.transform = `translateX(-${homeSlideIndex * 100}%)`;

  slideEls.forEach((slide, i) => {
    slide.classList.toggle("active", i === homeSlideIndex);
  });

  dotEls.forEach((dot, i) => {
    dot.classList.toggle("active", i === homeSlideIndex);
  });
}

setInterval(() => {
  showHomeSlide(homeSlideIndex + 1);
}, 4000);

function openInspectionImage(src) {
  document.getElementById("inspectionImageModal").style.display = "block";

  document.getElementById("inspectionModalImage").src = src;
}

function closeInspectionImage() {
  document.getElementById("inspectionImageModal").style.display = "none";
}

// ===== PDFのアプリ内表示 =====

// 新規タブでブラウザ標準のPDFビューア（Chromeの場合はスクリーンショットのような画面）が
// 開くよう、Googleドライブの共有リンクをPDF本体への直リンクに変換する
// GoogleドライブのPDFビューア（/view）で新規タブに開けるよう、URLの形式をそろえる
// （/uc?export=download 形式はダウンロードが強制されてしまうため使わない）
// Googleドライブのページ（独自UIの画面）を経由せず、PDFの生データを直接返す形式にする。
// これによりGoogleドライブの画面は経由せず、ブラウザ自体のPDFビューアがそのまま開く。
// （export=download はダウンロードを強制してしまうため使わない）
// Googleドライブの通常画面（フォルダ表示など）は経由せず、埋め込み専用の軽量表示
// （/preview）を新規タブで開く。ダウンロードが強制されない、確実な方式。
function toDirectPdfUrl(url) {
  const match = url.match(/drive\.google\.com\/file\/d\/([^/]+)/);
  if (match) {
    return `https://drive.google.com/file/d/${match[1]}/preview`;
  }
  return url;
}

// Googleドライブ等、既存のPDFファイルを新規タブで開く
function openPdfViewer(url) {
  if (!url) return;
  window.open(toDirectPdfUrl(url), "_blank", "noopener");
}

// 利用規約（ログイン前・ログイン後どちらからでも開ける）
function openTerms() {
  const modal = document.getElementById("termsModal");
  if (modal) modal.classList.add("open");
}

function closeTerms() {
  const modal = document.getElementById("termsModal");
  if (modal) modal.classList.remove("open");
}

// ===== 設定画面 =====

function applyFontSize(size) {
  const validSize = ["small", "medium", "large"].includes(size) ? size : "small";
  document.body.classList.remove(
    "owners-font-size-small",
    "owners-font-size-medium",
    "owners-font-size-large"
  );
  document.body.classList.add(`owners-font-size-${validSize}`);

  document.querySelectorAll(".font-size-btn[data-font-size]").forEach((button) => {
    const active = button.dataset.fontSize === validSize;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", active ? "true" : "false");
  });

  return validSize;
}

function setFontSize(size) {
  const validSize = applyFontSize(size);
  localStorage.setItem("ownersPortalFontSize", validSize);
}

function renderSettingsPage() {
  const savedFontSize = localStorage.getItem("ownersPortalFontSize") || "small";
  applyFontSize(savedFontSize);

  const emailEl = document.getElementById("settingsEmail");
  if (emailEl) emailEl.textContent = currentUserEmail || "取得できませんでした";

  const rememberEl = document.getElementById("settingsRememberStatus");
  if (rememberEl) {
    const remembered = !!localStorage.getItem("rememberedEmail");
    rememberEl.textContent = remembered
      ? "有効（このブラウザでログイン状態が保持されます）"
      : "無効";
  }

  const msgEl = document.getElementById("settingsPasswordMessage");
  if (msgEl) {
    msgEl.textContent = "";
    msgEl.className = "settings-message";
  }

  const pushToggle = document.getElementById("pushToggle");
  if (pushToggle) {
    pushToggle.disabled = !oneSignalInstance;
    pushToggle.checked = !!oneSignalInstance?.User.PushSubscription.optedIn;
  }

  const pushMsgEl = document.getElementById("settingsPushMessage");
  if (pushMsgEl) {
    pushMsgEl.textContent = "";
    pushMsgEl.className = "settings-message";
  }

  if (!oneSignalInstance) {
    oneSignalReady
      .then(() => syncPushToggleState())
      .catch((error) => {
        setPushMessage(
          "通知サービスを初期化できませんでした。ページを再読み込みするか、管理者にお問い合わせください。",
          "error"
        );
        console.error("プッシュ通知を利用できません：", error);
      });
  }
}

// パスワード再設定メールを送信する
function sendPasswordResetFromSettings() {
  const msgEl = document.getElementById("settingsPasswordMessage");
  const btn = document.getElementById("settingsResetPasswordBtn");

  if (!currentUserEmail) {
    if (msgEl) {
      msgEl.textContent = "メールアドレスが取得できませんでした。";
      msgEl.className = "settings-message settings-message-error";
    }
    return;
  }

  if (btn) btn.disabled = true;

  auth
    .sendPasswordResetEmail(currentUserEmail)
    .then(() => {
      if (msgEl) {
        msgEl.textContent = `${currentUserEmail} 宛にパスワード再設定メールを送信しました。メール内のリンクから再設定してください。`;
        msgEl.className = "settings-message settings-message-success";
      }
    })
    .catch((error) => {
      if (msgEl) {
        msgEl.textContent = "送信に失敗しました：" + error.message;
        msgEl.className = "settings-message settings-message-error";
      }
    })
    .finally(() => {
      if (btn) btn.disabled = false;
    });
}

// このブラウザに記憶されたログイン情報（メールアドレス）を削除する
function clearRememberedLoginFromSettings() {
  localStorage.removeItem("rememberedEmail");
  renderSettingsPage();

  const msgEl = document.getElementById("settingsPasswordMessage");
  if (msgEl) {
    msgEl.textContent = "このブラウザに記憶されたログイン情報を削除しました。";
    msgEl.className = "settings-message settings-message-success";
  }
}

// ===== プッシュ通知（OneSignal経由） =====
const ONESIGNAL_APP_ID = "0c390058-261f-4326-ba0e-bb512f2b7257";
let oneSignalInstance = null;
let oneSignalInitError = null;
let resolveOneSignalReady;
let rejectOneSignalReady;
const oneSignalReady = new Promise((resolve, reject) => {
  resolveOneSignalReady = resolve;
  rejectOneSignalReady = reject;
});
oneSignalReady.catch(() => {});

const oneSignalSdkScript = document.querySelector(
  'script[src="https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js"]'
);
if (oneSignalSdkScript) {
  oneSignalSdkScript.addEventListener("error", () => {
    const error = new Error("OneSignal Web SDK を読み込めませんでした。");
    oneSignalInitError = error;
    rejectOneSignalReady(error);
    console.error(error);
  });
}

window.OneSignalDeferred = window.OneSignalDeferred || [];
window.OneSignalDeferred.push(async (OneSignal) => {
  try {
    await OneSignal.init({
      appId: ONESIGNAL_APP_ID,
      serviceWorkerPath: "/OwnersPortal/OneSignalSDKWorker.js",
      serviceWorkerParam: { scope: "/OwnersPortal/" }
    });
    oneSignalInstance = OneSignal;
    resolveOneSignalReady(OneSignal);
    syncPushToggleState();
  } catch (error) {
    oneSignalInitError = error;
    rejectOneSignalReady(error);
    console.error("OneSignal の初期化に失敗しました：", error);
  }
});

// iOSのSafariは「ホーム画面に追加」した状態（PWA起動）でないと通知を受け取れない
function isIOS() {
  return (
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

function isStandalonePWA() {
  return (
    window.navigator.standalone === true ||
    window.matchMedia("(display-mode: standalone)").matches
  );
}

function setPushMessage(text, type) {
  const msgEl = document.getElementById("settingsPushMessage");
  if (!msgEl) return;
  msgEl.textContent = text;
  msgEl.className =
    "settings-message" + (type ? " settings-message-" + type : "");
}

function syncPushToggleState() {
  const toggle = document.getElementById("pushToggle");
  if (!toggle || !oneSignalInstance) return;

  toggle.checked = !!oneSignalInstance.User.PushSubscription.optedIn;
  toggle.disabled = false;
}

async function onPushToggleChange() {
  const toggle = document.getElementById("pushToggle");
  if (!toggle) return;

  if (toggle.checked) {
    toggle.disabled = true;
    try {
      const ok = await enablePushNotifications();
      toggle.checked = ok;
    } finally {
      toggle.disabled = false;
    }
  } else {
    toggle.disabled = true;
    try {
      await disablePushNotifications();
    } finally {
      toggle.disabled = false;
    }
  }
}

async function enablePushNotifications() {
  if (isIOS() && !isStandalonePWA()) {
    setPushMessage(
      "iPhone・iPadでは、ホーム画面に追加してから開いた状態でないと通知を有効にできません。共有ボタンから「ホーム画面に追加」してください。",
      "error"
    );
    return false;
  }

  try {
    const OneSignal = await oneSignalReady;
    await OneSignal.Notifications.requestPermission();

    if (Notification.permission !== "granted") {
      setPushMessage("通知が許可されませんでした。", "error");
      return false;
    }

    await OneSignal.User.PushSubscription.optIn();
    syncPushToggleState();

    setPushMessage(
      "この端末の通知登録が完了しました。新着通知を届けるには、管理者側の通知送信設定も必要です。",
      "success"
    );
    return true;
  } catch (e) {
    console.error("プッシュ通知の有効化に失敗しました：", e);
    const detail = oneSignalInitError
      ? "OneSignalの初期化に失敗しました。OneSignalのサイトURL設定とService Workerの公開状態を確認してください。"
      : "通知の設定に失敗しました：" + e.message;
    setPushMessage(detail, "error");
    return false;
  }
}

async function disablePushNotifications() {
  try {
    const OneSignal = await oneSignalReady;
    await OneSignal.User.PushSubscription.optOut();
    syncPushToggleState();
    setPushMessage("この端末への通知をOFFにしました。", "success");
  } catch (e) {
    console.error("プッシュ通知の無効化に失敗しました：", e);
    setPushMessage("通知の解除に失敗しました：" + e.message, "error");
  }
}

// ===== ダッシュボード（グラフ表示） =====

let paymentChartInstance = null;
let occupancyChartInstance = null;
let repairChartInstance = null;

// 文字列から金額（数字）だけを取り出す（"¥12,000" や "12,000円" などに対応）
function parseAmount(text) {
  if (!text) return 0;
  const n = Number(String(text).replace(/[^0-9.-]/g, ""));
  return isNaN(n) ? 0 : n;
}

async function renderDashboardCharts() {
  if (typeof Chart === "undefined") {
    console.error(
      "Chart.jsが読み込まれていません。CDNのURLやネットワーク接続を確認してください。"
    );
    return;
  }

  // ダッシュボードで使うデータが未取得なら、念のためここで取得しておく
  await Promise.all([
    ensureRecruitLoaded(),
    ensureRepairLoaded(),
    loadPayments()
  ]);

  renderPaymentChart();
  renderOccupancyChart();
  renderRepairChart();
}

// ① お支払い金額の月別推移
function renderPaymentChart() {
  const canvas = document.getElementById("paymentChart");
  if (!canvas || typeof Chart === "undefined") return;

  const totalsByMonth = {};
  allPayments.forEach((item) => {
    const key = item.month; // "YYYY-MM"
    if (!key) return;
    totalsByMonth[key] = (totalsByMonth[key] || 0) + Number(item.price || 0);
  });

  const months = Object.keys(totalsByMonth).sort();
  const labels = months.map((m) => {
    const [y, mo] = m.split("-");
    return `${y}/${mo}`;
  });
  const data = months.map((m) => totalsByMonth[m]);

  if (paymentChartInstance) paymentChartInstance.destroy();
  paymentChartInstance = new Chart(canvas, {
    type: "bar",
    data: {
      labels,
      datasets: [
        {
          label: "月別合計金額（円）",
          data,
          backgroundColor: "#d4002a"
        }
      ]
    },
    options: {
      responsive: true,
      plugins: { legend: { display: false } },
      scales: {
        y: {
          beginAtZero: true,
          ticks: {
            callback: (v) => v.toLocaleString() + "円"
          }
        }
      }
    }
  });
}

// 入居率（propertiesの建物情報から集計）
function renderOccupancyChart() {
  const canvas = document.getElementById("occupancyChart");
  if (!canvas || typeof Chart === "undefined") return;

  const buildings = Object.values(properties);

  const total = buildings.reduce(
    (sum, item) => sum + parseInt(item.totalUnits, 10),
    0
  );

  const occupied = buildings.reduce(
    (sum, item) => sum + parseInt(item.occupiedUnits, 10),
    0
  );

  const vacancy = Math.max(0, total - occupied);
  const rate = total > 0 ? Math.round((occupied / total) * 100) : 0;

  if (occupancyChartInstance) occupancyChartInstance.destroy();

  occupancyChartInstance = new Chart(canvas, {
    type: "doughnut",
    data: {
      labels: ["ご入居済", "空室・募集中など"],
      datasets: [
        {
          data: [occupied, vacancy],
          backgroundColor: ["#d4002a", "#e0e0e0"]
        }
      ]
    },
    options: {
      responsive: true,
      plugins: {
        legend: {
          position: "bottom"
        }
      }
    }
  });

  const summaryEl = document.getElementById("occupancyChartSummary");
  if (summaryEl) {
    summaryEl.textContent =
      `入居率 ${rate}%（${occupied} / ${total}戸）`;
  }
}

// ③ 修繕負担内訳（オーナー様負担／入居者様負担／大東負担の合計金額）
function renderRepairChart() {
  const canvas = document.getElementById("repairChart");
  const emptyEl = document.getElementById("repairChartEmpty");
  if (!canvas || typeof Chart === "undefined") return;

  let ownerTotal = 0;
  let tenantTotal = 0;
  let companyTotal = 0;

  repairData.forEach((c) => {
    ownerTotal += parseAmount(c[5]);
    tenantTotal += parseAmount(c[6]);
    companyTotal += parseAmount(c[7]);
  });

  // 修繕データ自体が無い、または金額列が数字として読み取れない場合
  if (ownerTotal + tenantTotal + companyTotal === 0) {
    canvas.style.display = "none";
    if (emptyEl) emptyEl.style.display = "block";
    if (repairChartInstance) {
      repairChartInstance.destroy();
      repairChartInstance = null;
    }
    return;
  }

  canvas.style.display = "";
  if (emptyEl) emptyEl.style.display = "none";

  if (repairChartInstance) repairChartInstance.destroy();
  repairChartInstance = new Chart(canvas, {
    type: "pie",
    data: {
      labels: ["オーナー様負担", "入居者様負担", "大東負担"],
      datasets: [
        {
          data: [ownerTotal, tenantTotal, companyTotal],
          backgroundColor: ["#d4002a", "#f2a900", "#4a90d9"]
        }
      ]
    },
    options: {
      responsive: true,
      plugins: {
        legend: { position: "bottom" },
        tooltip: {
          callbacks: {
            label: (ctx) =>
              `${ctx.label}: ${Number(ctx.raw).toLocaleString()}円`
          }
        }
      }
    }
  });
}

const API_URL =
  "https://script.google.com/macros/s/AKfycbzCtWCIN1T_5VJGxOaOitkEOdpCXf6iH-WHyg6HAjmQoQoFyn7wWPtkAOHTCl1PWgSx5A/exec";

let allPayments = [];
let paymentsLoaded = false;

const today = new Date();

let currentYear = today.getFullYear();
let currentMonth = today.getMonth() + 1;

const PAYMENTS_CACHE_KEY = "cachedPayments";
const PAYMENTS_RETRY_COUNT = 3; // 失敗時に自動で再試行する回数
const PAYMENTS_RETRY_DELAY_MS = 1000; // 再試行までの待ち時間

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// 直近で取得に成功したデータを端末に保存しておく
function savePaymentsCache(data) {
  try {
    localStorage.setItem(PAYMENTS_CACHE_KEY, JSON.stringify(data));
  } catch (e) {
    console.warn("お支払いデータのキャッシュ保存に失敗しました", e);
  }
}

// 保存済みのデータを読み出す（無ければ null）
function loadPaymentsCache() {
  try {
    const raw = localStorage.getItem(PAYMENTS_CACHE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

// ユーザーには生のエラー文を見せず、やさしい文言＋再試行ボタンだけを表示する
function showPaymentsFallback(usedCache) {
  const tbody = document.getElementById("paymentTableBody");
  if (!tbody) return;

  if (usedCache && allPayments.length > 0) {
    // キャッシュがある場合はエラー文を出さず、そのまま普段どおり表示する
    renderPayments();
    const notice = document.createElement("div");
    notice.style.cssText =
      "text-align:center;font-size:12px;color:#999;margin-top:8px;";
    notice.textContent =
      "最新の情報を取得できなかったため、前回取得した内容を表示しています。";
    tbody.parentElement.insertAdjacentElement("afterend", notice);
    return;
  }

  tbody.innerHTML = `
    <tr>
      <td colspan="3" style="text-align:center">
        只今読み込めませんでした。しばらくしてから再度お試しください。<br>
        <button class="retry-btn" onclick="paymentsLoaded=false;loadPayments();" style="margin-top:10px;">
          再読み込み
        </button>
      </td>
    </tr>
  `;
}

async function fetchPaymentsOnce(idToken) {
  const res = await fetch(
    `${API_URL}?idToken=${encodeURIComponent(idToken)}`,
    { cache: "no-store" } // ブラウザに古い結果をキャッシュさせず、毎回必ず最新を取得する
  );
  const text = await res.text();

  let json;
  try {
    json = JSON.parse(text);
  } catch (e) {
    // Apps Script側の不調などでHTMLが返ってきた場合はここに来る
    throw new Error("invalid-json-response");
  }

  if (json && json.error) {
    throw new Error("api-error");
  }

  if (!Array.isArray(json)) {
    throw new Error("unexpected-format");
  }

  return json;
}

async function loadPayments() {
  if (paymentsLoaded) {
    renderPayments();
    return;
  }

  try {
    // ログイン中のユーザーであることを証明するトークンを取得
    const idToken = auth.currentUser
      ? await auth.currentUser.getIdToken()
      : null;

    if (!idToken) {
      // 未ログインの一瞬だけ発生しうるので、キャッシュがあればそれを出す
      const cached = loadPaymentsCache();
      if (cached) {
        allPayments = cached;
        paymentsLoaded = true;
      }
      showPaymentsFallback(!!cached);
      return;
    }

    let json = null;
    let lastError = null;

    for (let attempt = 0; attempt < PAYMENTS_RETRY_COUNT; attempt++) {
      try {
        json = await fetchPaymentsOnce(idToken);
        lastError = null;
        break;
      } catch (e) {
        lastError = e;
        if (attempt < PAYMENTS_RETRY_COUNT - 1) {
          await sleep(PAYMENTS_RETRY_DELAY_MS);
        }
      }
    }

    if (lastError) {
      console.error("お支払い情報の取得に失敗しました：", lastError);
      const cached = loadPaymentsCache();
      if (cached) {
        allPayments = cached;
        paymentsLoaded = true;
      }
      showPaymentsFallback(!!cached);
      return;
    }

    allPayments = json;
    paymentsLoaded = true;
    savePaymentsCache(json);

    // 今月にデータがまだ無い場合、データがある一番新しい月を最初に表示する
    jumpToLatestAvailableMonth();

    renderPayments();
  } catch (e) {
    console.error("お支払い情報の取得中に予期しないエラーが発生しました：", e);
    const cached = loadPaymentsCache();
    if (cached) {
      allPayments = cached;
      paymentsLoaded = true;
    }
    showPaymentsFallback(!!cached);
  }
}

// 今表示している月にデータが無い場合、データがある一番新しい月に移動する
function jumpToLatestAvailableMonth() {
  const currentKey = `${currentYear}-${String(currentMonth).padStart(2, "0")}`;

  const hasCurrentMonthData = allPayments.some((x) => x.month === currentKey);
  if (hasCurrentMonthData) return; // 今月にデータがあるなら、そのままでよい

  const range = getSelectableRange();
  const availableMonths = allPayments
    .map((x) => x.month)
    .filter((month) => /^\d{4}-\d{2}$/.test(month))
    .filter((month) => {
      const [year, monthNumber] = month.split("-").map(Number);
      return isSelectablePaymentMonth(year, monthNumber, range);
    })
    .sort();

  if (availableMonths.length === 0) return; // データが無ければ何もしない

  const latest = availableMonths[availableMonths.length - 1];
  const [y, m] = latest.split("-").map(Number);

  currentYear = y;
  currentMonth = m;
}

function renderPayments() {
  const key = `${currentYear}-${String(currentMonth).padStart(2, "0")}`;

  const list = allPayments.filter((x) => x.month === key);

  document.getElementById(
    "paymentMonth"
  ).textContent = `${currentYear}年${String(currentMonth).padStart(2, "0")}月`;

  const tbody = document.getElementById("paymentTableBody");

  tbody.innerHTML = "";

  let total = 0;

  if (list.length === 0) {
    const availableMonths = [...new Set(allPayments.map((x) => x.month))]
      .sort()
      .join(", ");

    tbody.innerHTML = `
    <tr>
      <td colspan="3" style="text-align:center">
      該当データがありません<br>
      <span style="font-size:12px;color:#999;">
        （取得件数：全${allPayments.length}件 / データがある月：${
      availableMonths || "なし"
    }）
      </span>
      </td>
    </tr>
    `;
  } else {
    list.forEach((item) => {
      total += Number(item.price);

      tbody.innerHTML += `
      <tr>

        <td>
         <a class="document-link" href="javascript:void(0)" data-pdf-url="${
           item.pdf
         }" onclick="openPdfViewer(this.dataset.pdfUrl)">
  ${item.title}
  <span class="material-icons">picture_as_pdf</span>
</a>
        </td>

        <td>${item.date}</td>

        <td>${Number(item.price).toLocaleString()}円</td>

      </tr>
      `;
    });
  }

  document.getElementById("paymentTotal").textContent =
    total.toLocaleString() + "円";

  updateButtons();
}

function updateButtons() {
  const range = getSelectableRange();
  const currentMonthIndex = currentYear * 12 + currentMonth - 1;
  const minMonthIndex = range.minYear * 12 + range.minMonth - 1;
  const maxMonthIndex = range.maxYear * 12 + range.maxMonth - 1;
  const prevButton = document.getElementById("prevMonthBtn");
  const nextButton = document.getElementById("nextMonthBtn");

  if (prevButton) prevButton.disabled = currentMonthIndex <= minMonthIndex;
  if (nextButton) nextButton.disabled = currentMonthIndex >= maxMonthIndex;
}

function renderPaymentsWithLoading() {
  const overlay = document.getElementById("loadingOverlay");
  if (overlay) overlay.style.display = "flex";

  setTimeout(() => {
    try {
      renderPayments();
    } catch (e) {
      console.error(e);
    } finally {
      if (overlay) overlay.style.display = "none";
    }
  }, 500);
}

document.getElementById("prevMonthBtn").onclick = () => {
  const range = getSelectableRange();
  if (isSelectablePaymentMonth(currentYear, currentMonth - 1, range)) {
    currentMonth--;
    if (currentMonth === 0) {
      currentMonth = 12;
      currentYear--;
    }

    renderPaymentsWithLoading();
  }
};

document.getElementById("nextMonthBtn").onclick = () => {
  const range = getSelectableRange();
  if (isSelectablePaymentMonth(currentYear, currentMonth + 1, range)) {
    currentMonth++;
    if (currentMonth === 13) {
      currentMonth = 1;
      currentYear++;
    }

    renderPaymentsWithLoading();
  }
};

// ===== 月々のお支払い：年月選択カレンダー =====

let pickerYear = 2026;

function openMonthPicker() {
  const range = getSelectableRange();
  pickerYear = Math.max(range.minYear, Math.min(currentYear, range.maxYear));
  renderMonthPicker();

  const modal = document.getElementById("monthPickerModal");
  if (modal) modal.classList.add("open");
}

function openNoticeYearPicker() {
  renderNoticeYearControls();
  const modal = document.getElementById("noticeYearPickerModal");
  if (modal) modal.classList.add("open");
}

function closeNoticeYearPicker() {
  const modal = document.getElementById("noticeYearPickerModal");
  if (modal) modal.classList.remove("open");
}

function closeMonthPicker() {
  const modal = document.getElementById("monthPickerModal");
  if (modal) modal.classList.remove("open");
}

function changePickerYear(diff) {
  const range = getSelectableRange();
  const nextYear = pickerYear + diff;
  if (nextYear < range.minYear || nextYear > range.maxYear) return;

  pickerYear = nextYear;
  renderMonthPicker();
}

// 選択できる範囲（前月・次月ボタンと同じルール：2026年1月〜今月の翌月まで）
function getSelectableRange() {
  const today = new Date();
  const nextMonth = new Date(today.getFullYear(), today.getMonth() + 1, 1);
  return {
    minYear: 2026,
    minMonth: 1,
    maxYear: nextMonth.getFullYear(),
    maxMonth: nextMonth.getMonth() + 1
  };
}

function isSelectablePaymentMonth(year, month, range = getSelectableRange()) {
  if (month < 1) {
    year--;
    month = 12;
  } else if (month > 12) {
    year++;
    month = 1;
  }

  const monthIndex = year * 12 + month - 1;
  const minMonthIndex = range.minYear * 12 + range.minMonth - 1;
  const maxMonthIndex = range.maxYear * 12 + range.maxMonth - 1;
  return monthIndex >= minMonthIndex && monthIndex <= maxMonthIndex;
}

function renderMonthPicker() {
  const yearEl = document.getElementById("monthPickerYear");
  const gridEl = document.getElementById("monthPickerGrid");
  if (!yearEl || !gridEl) return;

  yearEl.textContent = `${pickerYear}年`;

  const range = getSelectableRange();
  const prevYearButton = document.getElementById("monthPickerPrevYearBtn");
  const nextYearButton = document.getElementById("monthPickerNextYearBtn");
  if (prevYearButton) prevYearButton.disabled = pickerYear <= range.minYear;
  if (nextYearButton) nextYearButton.disabled = pickerYear >= range.maxYear;

  // データがある月は見た目で分かるようにする
  const availableMonths = new Set(allPayments.map((x) => x.month));

  let html = "";
  for (let m = 1; m <= 12; m++) {
    const key = `${pickerYear}-${String(m).padStart(2, "0")}`;

    const tooOld =
      pickerYear < range.minYear ||
      (pickerYear === range.minYear && m < range.minMonth);
    const tooNew =
      pickerYear > range.maxYear ||
      (pickerYear === range.maxYear && m > range.maxMonth);

    const disabled = tooOld || tooNew;
    const isCurrent = pickerYear === currentYear && m === currentMonth;
    const hasData = availableMonths.has(key);

    const classes = [
      "month-picker-cell",
      disabled ? "disabled" : "",
      isCurrent ? "current" : "",
      hasData ? "has-data" : ""
    ]
      .filter(Boolean)
      .join(" ");

    html += `<button class="${classes}" ${
      disabled ? "disabled" : `onclick="selectPickerMonth(${m})"`
    }>${m}月</button>`;
  }

  gridEl.innerHTML = html;
}

function selectPickerMonth(m) {
  if (!isSelectablePaymentMonth(pickerYear, m)) return;

  currentYear = pickerYear;
  currentMonth = m;

  closeMonthPicker();
  renderPaymentsWithLoading();
}

// ===== 年間収支内訳書 =====

// 掲載データが用意されている最初の年（それより前へは戻れません）
const INCOME_START_YEAR = 2026;

// 年間収支内訳書：認証付きAPI（SECURE_API_URL, type=incomeStatement）経由で取得します。

let allIncomeDocs = [];
let incomeLoaded = false;

const incomeToday = new Date();
let currentIncomeYear = incomeToday.getFullYear();

async function loadIncome() {
  if (incomeLoaded) {
    renderIncome();
    return;
  }

  try {
    const text = await fetchSecureCsv("incomeStatement");

    const rows = parseCSV(text).slice(1); // ヘッダー行を除く

    allIncomeDocs = rows
      .map((cols) => {
        return {
          year: (cols[0] || "").trim(),
          title: (cols[1] || "").trim(),
          date: (cols[2] || "").trim(),
          pdf: (cols[3] || "").trim()
        };
      })
      // 年が4桁の数字になっている行のみ有効データとして扱う
      // （説明行や記入例が残っていても表示に影響しないようにするため）
      .filter((item) => /^\d{4}$/.test(item.year));

    incomeLoaded = true;

    renderIncome();
  } catch (e) {
    console.error(e);
  }
}

function renderIncome() {
  renderIncomeYearControls();

  const list = allIncomeDocs.filter(
    (x) => Number(x.year) === currentIncomeYear
  );

  const tbody = document.getElementById("incomeTableBody");

  tbody.innerHTML = "";

  if (list.length === 0) {
    tbody.innerHTML = `
    <tr>
      <td colspan="2" style="text-align:center">
      該当データがありません
      </td>
    </tr>
    `;
  } else {
    list.forEach((item) => {
      tbody.innerHTML += `
      <tr>

        <td>
         <a class="document-link" href="javascript:void(0)" data-pdf-url="${item.pdf}" onclick="openPdfViewer(this.dataset.pdfUrl)">
  ${item.title}
  <span class="material-icons">picture_as_pdf</span>
</a>
        </td>

        <td>${item.date}</td>

      </tr>
      `;
    });
  }
}

function renderIncomeWithLoading() {
  const overlay = document.getElementById("loadingOverlay");
  if (overlay) overlay.style.display = "flex";

  setTimeout(() => {
    try {
      renderIncome();
    } catch (e) {
      console.error(e);
    } finally {
      if (overlay) overlay.style.display = "none";
    }
  }, 500);
}

function renderIncomeYearControls() {
  const yearEl = document.getElementById("incomeYear");
  const prevButton = document.getElementById("prevIncomeYearBtn");
  const nextButton = document.getElementById("nextIncomeYearBtn");
  const yearGrid = document.getElementById("incomeYearPickerGrid");
  if (!yearEl || !prevButton || !nextButton || !yearGrid) return;

  const minYear = INCOME_START_YEAR;
  const maxYear = Math.max(minYear, incomeToday.getFullYear());
  currentIncomeYear = Math.max(minYear, Math.min(currentIncomeYear, maxYear));

  yearEl.textContent = `${currentIncomeYear}年`;
  prevButton.disabled = currentIncomeYear <= minYear;
  nextButton.disabled = currentIncomeYear >= maxYear;

  let html = "";
  for (let year = minYear; year <= maxYear; year++) {
    const selected = year === currentIncomeYear;
    html += `<button type="button" class="year-picker-option${
      selected ? " selected" : ""
    }" ${selected ? 'aria-current="true"' : ""} onclick="selectIncomeYear(${year})">${year}年</button>`;
  }
  yearGrid.innerHTML = html;
}

function openIncomeYearPicker() {
  renderIncomeYearControls();
  const modal = document.getElementById("incomeYearPickerModal");
  if (modal) modal.classList.add("open");
}

function closeIncomeYearPicker() {
  const modal = document.getElementById("incomeYearPickerModal");
  if (modal) modal.classList.remove("open");
}

function changeIncomeYear(diff) {
  const minYear = INCOME_START_YEAR;
  const maxYear = Math.max(minYear, incomeToday.getFullYear());
  const nextYear = currentIncomeYear + diff;
  if (nextYear < minYear || nextYear > maxYear) return;

  currentIncomeYear = nextYear;
  renderIncomeWithLoading();
}

function selectIncomeYear(value) {
  const year = Number(value);
  const maxYear = Math.max(INCOME_START_YEAR, incomeToday.getFullYear());
  if (
    !Number.isInteger(year) ||
    year < INCOME_START_YEAR ||
    year > maxYear
  ) {
    return;
  }

  currentIncomeYear = year;
  closeIncomeYearPicker();
  renderIncomeWithLoading();
}

// ===== 領収書照会 =====

const RECEIPTS_CACHE_KEY = "cachedReceipts";
const RECEIPTS_RETRY_COUNT = 3;
let allReceipts = [];
let receiptsLoaded = false;
let receiptsLoading = false;
let currentReceiptYear = 2026;

function normalizeReceiptRows(rows) {
  if (!Array.isArray(rows)) {
    throw new Error("領収書APIのデータ形式が正しくありません。");
  }

  return rows.map((item, index) => {
    if (!item || typeof item !== "object") {
      throw new Error(`領収書データの${index + 1}件目が正しくありません。`);
    }

    const year = String(item.year || "").trim();
    const title = String(item.title || "").trim();
    const date = String(item.date || "").trim();
    const pdf = String(item.pdf || "").trim();
    let pdfUrl;

    try {
      pdfUrl = new URL(pdf);
    } catch {
      throw new Error(`領収書データの${index + 1}件目のPDF URLが正しくありません。`);
    }

    if (
      !/^\d{4}$/.test(year) ||
      !title ||
      !date ||
      (pdfUrl.protocol !== "http:" && pdfUrl.protocol !== "https:")
    ) {
      throw new Error(`領収書データの${index + 1}件目に不正な項目があります。`);
    }

    return { year, title, date, pdf };
  });
}

function saveReceiptsCache(data) {
  try {
    localStorage.setItem(RECEIPTS_CACHE_KEY, JSON.stringify(data));
  } catch (error) {
    console.warn("領収書データのキャッシュ保存に失敗しました。", error);
  }
}

function loadReceiptsCache() {
  try {
    const raw = localStorage.getItem(RECEIPTS_CACHE_KEY);
    return raw ? normalizeReceiptRows(JSON.parse(raw)) : null;
  } catch (error) {
    console.warn("領収書データのキャッシュを読み込めませんでした。", error);
    return null;
  }
}

async function fetchReceiptsOnce(idToken) {
  const response = await fetch(RECEIPTS_API_URL, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ action: "list", idToken }),
    cache: "no-store"
  });
  const responseText = await response.text();
  let result;

  try {
    result = JSON.parse(responseText);
  } catch {
    throw new Error("領収書APIが正しい応答を返しませんでした。");
  }

  if (!response.ok || !result || result.ok !== true) {
    throw new Error(
      result && result.message
        ? result.message
        : "領収書APIとの通信に失敗しました。"
    );
  }

  return normalizeReceiptRows(result.receipts);
}

function getReceiptYearBounds() {
  const availableYears = allReceipts
    .map((receipt) => Number(receipt.year))
    .filter((year) => Number.isInteger(year));
  const thisYear = new Date().getFullYear();

  return {
    minYear: Math.min(thisYear, ...availableYears),
    maxYear: Math.max(thisYear, ...availableYears)
  };
}

function renderReceiptYearControls() {
  const yearEl = document.getElementById("receiptYear");
  const prevButton = document.getElementById("prevReceiptYearBtn");
  const nextButton = document.getElementById("nextReceiptYearBtn");
  const yearGrid = document.getElementById("receiptYearPickerGrid");
  if (!yearEl || !prevButton || !nextButton || !yearGrid) return;

  const { minYear, maxYear } = getReceiptYearBounds();
  currentReceiptYear = Math.max(
    minYear,
    Math.min(currentReceiptYear, maxYear)
  );

  yearEl.textContent = `${currentReceiptYear}年`;
  prevButton.disabled = currentReceiptYear <= minYear;
  nextButton.disabled = currentReceiptYear >= maxYear;

  let html = "";
  for (let year = minYear; year <= maxYear; year++) {
    const selected = year === currentReceiptYear;
    html += `<button type="button" class="year-picker-option${
      selected ? " selected" : ""
    }" ${selected ? 'aria-current="true"' : ""} onclick="selectReceiptYear(${year})">${year}年</button>`;
  }
  yearGrid.innerHTML = html;
}

function renderReceipts() {
  const tbody = document.getElementById("receiptTableBody");
  const status = document.getElementById("receiptStatus");
  if (!tbody || !status) return;

  renderReceiptYearControls();
  const receipts = allReceipts.filter(
    (receipt) => Number(receipt.year) === currentReceiptYear
  );
  tbody.replaceChildren();

  if (receipts.length === 0) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 2;
    cell.textContent = "該当する領収書はありません。";
    row.appendChild(cell);
    tbody.appendChild(row);
    status.textContent = `${currentReceiptYear}年の領収書はありません。`;
    return;
  }

  receipts.forEach((receipt) => {
    const row = document.createElement("tr");
    const titleCell = document.createElement("td");
    const dateCell = document.createElement("td");
    const titleLink = document.createElement("a");

    titleLink.className = "document-link";
    titleLink.href = toDirectPdfUrl(receipt.pdf);
    titleLink.target = "_blank";
    titleLink.rel = "noopener noreferrer";
    titleLink.textContent = receipt.title;
    titleLink.setAttribute(
      "aria-label",
      `${receipt.title}の領収書PDFを開く`
    );
    titleCell.appendChild(titleLink);
    dateCell.textContent = receipt.date;
    row.append(titleCell, dateCell);
    tbody.appendChild(row);
  });

  status.textContent = `${currentReceiptYear}年の領収書を${receipts.length}件表示しています。`;
}

function openReceiptYearPicker() {
  renderReceiptYearControls();
  const modal = document.getElementById("receiptYearPickerModal");
  if (modal) modal.classList.add("open");
}

function closeReceiptYearPicker() {
  const modal = document.getElementById("receiptYearPickerModal");
  if (modal) modal.classList.remove("open");
}

function changeReceiptYear(diff) {
  const { minYear, maxYear } = getReceiptYearBounds();
  const nextYear = currentReceiptYear + diff;
  if (nextYear < minYear || nextYear > maxYear) return;

  currentReceiptYear = nextYear;
  renderReceipts();
}

function selectReceiptYear(year) {
  const { minYear, maxYear } = getReceiptYearBounds();
  if (!Number.isInteger(year) || year < minYear || year > maxYear) return;

  currentReceiptYear = year;
  closeReceiptYearPicker();
  renderReceipts();
}

async function loadReceipts(forceRefresh) {
  if (receiptsLoading) return;

  const status = document.getElementById("receiptStatus");
  if (!status || !document.getElementById("receiptTableBody")) return;
  if (receiptsLoaded && !forceRefresh) {
    renderReceipts();
    return;
  }

  renderReceiptYearControls();
  if (!forceRefresh) {
    const cached = loadReceiptsCache();
    if (cached) {
      allReceipts = cached;
      receiptsLoaded = true;
      renderReceipts();
    }
  }

  receiptsLoading = true;
  if (!receiptsLoaded) status.textContent = "領収書を読み込んでいます。";

  try {
    if (!RECEIPTS_API_URL) {
      throw new Error("領収書APIのURLが設定されていません。");
    }

    const idToken = auth.currentUser
      ? await auth.currentUser.getIdToken()
      : null;
    if (!idToken) {
      throw new Error("ログイン状態を確認できません。再度ログインしてください。");
    }

    let receipts = null;
    let lastError = null;
    for (let attempt = 0; attempt < RECEIPTS_RETRY_COUNT; attempt++) {
      try {
        receipts = await fetchReceiptsOnce(idToken);
        lastError = null;
        break;
      } catch (error) {
        lastError = error;
        if (attempt < RECEIPTS_RETRY_COUNT - 1) {
          await sleep(PAYMENTS_RETRY_DELAY_MS);
        }
      }
    }
    if (lastError) throw lastError;

    allReceipts = receipts;
    receiptsLoaded = true;
    saveReceiptsCache(receipts);
    renderReceipts();
  } catch (error) {
    console.error("領収書データの取得に失敗しました。", error);
    if (receiptsLoaded) {
      renderReceipts();
      status.textContent =
        "最新の領収書を取得できなかったため、前回取得した内容を表示しています。";
      return;
    }

    status.textContent = RECEIPTS_API_URL
      ? "領収書を読み込めませんでした。時間をおいて再度お試しください。"
      : "領収書APIが未設定です。管理者が設定を完了するまでお待ちください。";
    const retryButton = document.createElement("button");
    retryButton.type = "button";
    retryButton.className = "retry-btn";
    retryButton.textContent = "再読み込み";
    retryButton.addEventListener("click", () => loadReceipts(true));
    status.append(" ", retryButton);
  } finally {
    receiptsLoading = false;
  }
}

// 保存された文字サイズをページ表示時に適用
applyFontSize(localStorage.getItem("ownersPortalFontSize") || "small");

// Enterログイン機構20270102↓

// ログイン画面では、入力欄にカーソルがなくても Enter でログインする
document.addEventListener("keydown", (event) => {
  if (event.key !== "Enter" || event.isComposing || event.repeat) return;

  // ボタンやリンクなどを選択中のときは、本来の動作を優先する
  if (event.target !== document.body) return;

  const loginPage = document.getElementById("loginPage");
  if (getComputedStyle(loginPage).display === "none") return;

  // 利用規約を開いているときは何もしない
  const terms = document.getElementById("termsModal");
  if (getComputedStyle(terms).display !== "none") return;

  event.preventDefault();
  document.getElementById("loginForm").requestSubmit(); // ログインボタンと同じ動作
});
