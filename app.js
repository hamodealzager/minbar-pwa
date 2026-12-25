// ==========================================
// 1. الإعدادات والمفاتيح الأساسية
// ==========================================
const GEMINI_API_KEY = "AIzaSyARwWUK8xtEb32RuEEk0l7YdUHWt2Qo5W4";
const GOOGLE_CLIENT_ID = "72373674564-k1r94i5966idniba3hchtobgbamik91o.apps.googleusercontent.com";

// ==========================================
// 2. تسجيل الـ Service Worker لتطبيق الـ PWA
// ==========================================
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("sw.js")
      .then(() => console.log("Service Worker مسجل بنجاح"))
      .catch((err) => console.error("فشل تسجيل Service Worker:", err));
  });
}

// ==========================================
// 3. التنقل بين التبويبات (الرئيسية، الذكاء الاصطناعي، حسابي)
// ==========================================
function switchTab(tabId) {
  document.querySelectorAll(".tab-content").forEach((el) => {
    el.style.display = "none";
    el.classList.remove("active");
  });
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.classList.remove("active");
  });

  const target = document.getElementById(tabId);
  if (target) {
    target.style.display = "block";
    target.classList.add("active");
  }

  const activeBtn = document.querySelector(`[data-tab="${tabId}"]`);
  if (activeBtn) {
    activeBtn.classList.add("active");
  }
}

// ==========================================
// 4. ربط Gemini API الحقيقي
// ==========================================
async function askGemini() {
  const inputEl = document.getElementById("ai-input");
  const outputEl = document.getElementById("ai-output");
  if (!inputEl || !outputEl) return;

  const prompt = inputEl.value.trim();
  if (!prompt) {
    outputEl.innerText = "الرجاء كتابة سؤالك أولاً.";
    return;
  }

  outputEl.innerText = "جاري التفكير والاتصال بـ Gemini...";

  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${GEMINI_API_KEY}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
        }),
      }
    );

    const data = await response.json();

    if (data.error) {
      outputEl.innerText = `حدث خطأ من Gemini: ${data.error.message}`;
      return;
    }

    const reply =
      data.candidates?.[0]?.content?.parts?.[0]?.text ||
      "لم يتم الحصول على رد واضح.";
    outputEl.innerText = reply;
  } catch (error) {
    console.error("Gemini API Error:", error);
    outputEl.innerText = "تعذر الاتصال بالخادم، تأكد من اتصال الإنترنت.";
  }
}

// ==========================================
// 5. تسجيل الدخول عبر Google (Identity Services)
// ==========================================
function parseJwt(token) {
  const base64Url = token.split(".")[1];
  const base64 = base64Url.replace(/-/g, "+").replace(/_/g, "/");
  const jsonPayload = decodeURIComponent(
    atob(base64)
      .split("")
      .map((c) => "%" + ("00" + c.charCodeAt(0).toString(16)).slice(-2))
      .join("")
  );
  return JSON.parse(jsonPayload);
}

function handleCredentialResponse(response) {
  const user = parseJwt(response.credential);
  localStorage.setItem("minbar_user", JSON.stringify(user));
  renderUserProfile(user);
}

function renderUserProfile(user) {
  const profileBox = document.getElementById("user-profile");
  const loginBox = document.getElementById("google-login-container");
  if (!profileBox) return;

  if (user) {
    if (loginBox) loginBox.style.display = "none";
    profileBox.style.display = "block";
    profileBox.innerHTML = `
      <div style="text-align:center; padding:16px;">
        <img src="${user.picture}" alt="صورة الحساب" style="width:72px; height:72px; border-radius:50%; margin-bottom:10px;" />
        <h3>مرحباً، ${user.name}</h3>
        <p style="opacity:0.8;">${user.email}</p>
        <button onclick="logout()" style="margin-top:12px; padding:8px 18px; border-radius:8px; cursor:pointer;">تسجيل الخروج</button>
      </div>
    `;
  } else {
    profileBox.style.display = "none";
    if (loginBox) loginBox.style.display = "block";
  }
}

function logout() {
  localStorage.removeItem("minbar_user");
  renderUserProfile(null);
}

// تهيئة زر Google عند تحميل الصفحة
window.onload = function () {
  const savedUser = localStorage.getItem("minbar_user");
  if (savedUser) {
    renderUserProfile(JSON.parse(savedUser));
  }

  if (window.google && google.accounts && google.accounts.id) {
    google.accounts.id.initialize({
      client_id: GOOGLE_CLIENT_ID,
      callback: handleCredentialResponse,
    });

    const btnContainer = document.getElementById("google-btn");
    if (btnContainer) {
      google.accounts.id.renderButton(btnContainer, {
        theme: "filled_black",
        size: "large",
        text: "signin_with",
        shape: "pill",
      });
    }
  }
};
