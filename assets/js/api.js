/* ==========================================================================
   ГОККВД — клиент JSON API.
   Единая точка работы с сервером: сессия, CSRF-токен, разбор ошибок.
   Подключается на всех страницах перед portal.js.
   ========================================================================== */
(function () {
  "use strict";

  var state = {
    user: null,
    csrf: "",
    settings: {},
    loaded: false
  };

  function normalizePath(path) {
    if (!path) return "/";
    return path.charAt(0) === "/" ? path : "/" + path;
  }

  function extractError(data, status) {
    if (data && typeof data.error === "string" && data.error) return data.error;
    if (status === 401) return "Требуется авторизация";
    if (status === 403) return "Недостаточно прав";
    if (status === 404) return "Запрос не найден";
    if (status >= 500) return "Внутренняя ошибка сервера";
    return "Ошибка запроса (" + status + ")";
  }

  /**
   * Универсальный запрос к API.
   * @param {string} path
   * @param {{method?:string, body?:*, headers?:object}} [options]
   * @returns {Promise<object>}
   */
  async function request(path, options) {
    options = options || {};
    var method = (options.method || "GET").toUpperCase();
    var headers = Object.assign({ "Accept": "application/json" }, options.headers || {});
    var body = options.body;

    if (body !== undefined && body !== null && !(body instanceof FormData)) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(body);
    }
    if (method !== "GET" && method !== "HEAD" && state.csrf) {
      headers["X-CSRF-Token"] = state.csrf;
    }

    var response;
    try {
      response = await fetch(normalizePath(path), {
        method: method,
        headers: headers,
        body: body,
        credentials: "same-origin",
        cache: "no-store"
      });
    } catch (networkError) {
      var served = location.protocol === "http:" || location.protocol === "https:";
      var offline = new Error(
        served
          ? "Не удалось связаться с сервером. Проверьте подключение."
          : "Страница открыта не через сервер. Запустите server.py и откройте http://127.0.0.1:8000/ (на телефоне — http://IP-компьютера:8000/)."
      );
      offline.status = 0;
      offline.cause = networkError;
      throw offline;
    }

    var data = null;
    try { data = await response.json(); } catch (parseError) { /* ответ без JSON */ }

    if (data && typeof data.csrf === "string" && data.csrf) {
      state.csrf = data.csrf;
    }

    if (!response.ok || (data && data.ok === false)) {
      var apiError = new Error(extractError(data, response.status));
      apiError.status = response.status;
      apiError.data = data;
      throw apiError;
    }
    return data || {};
  }

  var api = {
    state: state,

    get: function (path, options) {
      return request(path, Object.assign({}, options, { method: "GET" }));
    },
    post: function (path, body, options) {
      return request(path, Object.assign({}, options, { method: "POST", body: body || {} }));
    },
    put: function (path, body, options) {
      return request(path, Object.assign({}, options, { method: "PUT", body: body || {} }));
    },
    patch: function (path, body, options) {
      return request(path, Object.assign({}, options, { method: "PATCH", body: body || {} }));
    },
    del: function (path, options) {
      return request(path, Object.assign({}, options, { method: "DELETE" }));
    },

    /** Загружает текущего пользователя, CSRF-токен и публичные настройки. */
    async me() {
      var data = await request("/api/auth/me");
      state.user = data.user || null;
      state.csrf = data.csrf || "";
      state.settings = data.settings || {};
      state.loaded = true;
      return data;
    },

    async login(email, password) {
      var data = await request("/api/auth/login", {
        method: "POST",
        body: { email: email, password: password }
      });
      state.user = data.user || null;
      state.csrf = data.csrf || "";
      state.loaded = true;
      return data;
    },

    async logout() {
      try {
        await request("/api/auth/logout", { method: "POST", body: {} });
      } finally {
        state.user = null;
        state.csrf = "";
        state.loaded = true;
      }
    },

    isStaff: function () {
      return Boolean(state.user && state.user.role === "admin");
    },

    roleLabel: function (role) {
      return role === "admin" ? "Главный Администратор" : "Пользователь";
    },

    roleLanding: function () {
      return "admin.html";
    },

    /** Безопасная вставка текста в DOM. */
    text: function (value) {
      var div = document.createElement("div");
      div.textContent = value == null ? "" : String(value);
      return div.innerHTML;
    }
  };

  window.GOKKV_API = api;
})();
