/* ==========================================================================
   ГОККВД — панель Главного Администратора.
   Единственная роль в системе — admin (полный доступ ко всем разделам).
   ========================================================================== */
(function () {
  "use strict";

  var api = window.GOKKV_API;
  if (!api) return;

  var $ = function (selector, context) { return (context || document).querySelector(selector); };
  var $$ = function (selector, context) {
    return Array.prototype.slice.call((context || document).querySelectorAll(selector));
  };

  var state = {
    user: null,
    appeals: [],
    news: [],
    prices: [],
    doctors: [],
    documents: [],
    users: [],
    audit: [],
    activeSection: "overview"
  };

  var APPEAL_STATUS = {
    new: "Новое", in_progress: "В работе", answered: "Ответ подготовлен", rejected: "Отклонено"
  };
  var TITLES = {
    overview: ["Обзор", "Сводка по обращениям и материалам сайта."],
    appeals: ["Электронные обращения", "Рассмотрение обращений граждан и юридических лиц."],
    news: ["Новости", "Публикация, редактирование и архивирование материалов."],
    prices: ["Прейскурант", "Платные услуги, стоимость и расходные материалы."],
    doctors: ["Специалисты", "Специалисты, подразделения и кабинеты."],
    documents: ["Документы", "Нормативные документы и файлы для пациентов."],
    users: ["Администраторы", "Учётные записи Главного Администратора и блокировка доступа."],
    audit: ["Журнал аудита", "Действия администратора и изменения данных."],
    profile: ["Профиль", "E-mail для входа и пароль Главного Администратора."],
    settings: ["Настройки сайта", "Контакты, режим работы и системные параметры."]
  };

  function text(value) { return api.text(value == null ? "" : value); }

  function can(section) {
    var role = state.user && state.user.role;
    if (!role || role !== "admin" || !section || !TITLES[section]) return false;
    return true;
  }

  function flash(message, type) {
    var box = $("#staffError");
    if (!box) return;
    box.className = "form-message " + (type || "ok");
    box.hidden = false;
    box.textContent = message;
    setTimeout(function () { box.hidden = true; }, 5000);
  }

  function toast(message, type) {
    if (window.GOKKV_PORTAL) window.GOKKV_PORTAL.toast(message, type);
    else if (type === "error") flash(message, "err");
  }

  function statusPill(status, appeal) {
    var label = (appeal ? APPEAL_STATUS : STATUS)[status] || status;
    return '<span class="status-pill status-' + text(status) + '">' + text(label) + "</span>";
  }

  function formatDateTime(value) {
    if (!value) return "";
    var date = new Date(String(value).replace(" ", "T"));
    if (isNaN(date.getTime())) return String(value);
    return new Intl.DateTimeFormat("ru-RU", {
      day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit"
    }).format(date);
  }

  function options(map, selected) {
    return Object.keys(map).map(function (key) {
      return '<option value="' + key + '"' + (key === selected ? " selected" : "") + ">" + text(map[key]) + "</option>";
    }).join("");
  }

  /* ------------------------------------------------------------------ */
  /* Диалоги                                                            */
  /* ------------------------------------------------------------------ */
  var dialogCache = {};
  function dialog(id, title, body, footer) {
    if (dialogCache[id]) {
      dialogCache[id].querySelector(".portal-dialog-body").innerHTML = body;
      var actions = dialogCache[id].querySelector(".portal-dialog-actions");
      actions.innerHTML = footer || "";
      return dialogCache[id];
    }
    var node = document.createElement("dialog");
    node.className = "portal-dialog";
    node.id = id;
    node.innerHTML = '<div class="portal-dialog-head"><strong>' + text(title) + "</strong>" +
      '<button type="button" data-dialog-close aria-label="Закрыть">✕</button></div>' +
      '<div class="portal-dialog-body">' + body + "</div>" +
      '<div class="portal-dialog-actions">' + (footer || "") + "</div>";
    document.body.appendChild(node);
    dialogCache[id] = node;
    node.addEventListener("click", function (event) {
      if (event.target === node || event.target.closest("[data-dialog-close]")) closeDialog(node);
    });
    return node;
  }
  function openDialog(node) {
    if (typeof node.showModal === "function") node.showModal();
    else node.setAttribute("open", "");
  }
  function closeDialog(node) {
    if (typeof node.close === "function") node.close();
    else node.removeAttribute("open");
  }

  /* ------------------------------------------------------------------ */
  /* Навигация                                                          */
  /* ------------------------------------------------------------------ */
  function showSection(name) {
    if (!can(name)) return;
    state.activeSection = name;
    $$("[data-staff-nav]").forEach(function (button) {
      var current = button.getAttribute("data-staff-nav") === name;
      button.setAttribute("aria-current", current ? "page" : "false");
    });
    $$("[data-staff-section]").forEach(function (section) {
      section.classList.toggle("is-active", section.getAttribute("data-staff-section") === name);
    });
    var titles = TITLES[name] || [name, ""];
    $("#staffTitle").textContent = titles[0];
    $("#staffSubtitle").textContent = titles[1];
    loadSection(name);
    try { history.replaceState(null, "", "#" + name); } catch (error) {}
  }

  function loadSection(name) {
    var loaders = {
      overview: loadOverview,
      appeals: loadAppeals,
      news: loadNews,
      prices: loadPrices,
      doctors: loadDoctors,
      documents: loadDocuments,
      users: loadUsers,
      audit: loadAudit,
      profile: loadProfile,
      settings: loadSettings
    };
    if (loaders[name]) loaders[name]();
  }

  function setBusy(name, busy) {
    var section = $('[data-staff-section="' + name + '"]');
    if (section) section.setAttribute("aria-busy", busy ? "true" : "false");
  }

  /* ------------------------------------------------------------------ */
  /* Обзор                                                              */
  /* ------------------------------------------------------------------ */
  function loadOverview() {
    setBusy("overview", true);
    $$("[data-stat-perm]").forEach(function (card) {
      card.hidden = !can(card.getAttribute("data-stat-perm"));
    });
    $$("[data-overview-perm]").forEach(function (card) {
      card.hidden = !can(card.getAttribute("data-overview-perm"));
    });
    api.get("/api/stats").then(function (data) {
      var stats = data.stats || {};
      var map = {
        statAppeals: stats.appeals_new,
        statUsers: stats.users_total,
        statNews: stats.news_total
      };
      Object.keys(map).forEach(function (id) {
        var node = document.getElementById(id);
        if (node) node.textContent = map[id] == null ? "—" : String(map[id]);
      });
    }).catch(function (error) { flash(error.message, "err"); })
      .finally(function () { setBusy("overview", false); });

    if (can("appeals")) {
      api.get("/api/appeals").then(function (data) {
        state.appeals = data.appeals || [];
        var recent = state.appeals.slice(0, 5);
        $("#overviewAppeals").innerHTML = recent.length ? recent.map(function (item) {
          return '<div class="timeline-item"><time>' + text(item.created_at.slice(0, 10)) + "</time>" +
            "<span>" + text(item.public_id) + " · " + text(item.subject) + " " + statusPill(item.status, true) + "</span></div>";
        }).join("") : '<p class="muted">Обращений нет.</p>';
      }).catch(function () {});
    } else {
      $("#overviewAppeals").innerHTML = '<p class="muted">Раздел доступен администратору и регистратору.</p>';
    }
  }

  /* ------------------------------------------------------------------ */
  /* Обращения                                                          */
  /* ------------------------------------------------------------------ */
  function loadAppeals() {
    if (!can("appeals")) return;
    setBusy("appeals", true);
    var status = $("#appealStatusFilter") ? $("#appealStatusFilter").value : "";
    api.get("/api/appeals" + (status ? "?status=" + encodeURIComponent(status) : ""))
      .then(function (data) {
        state.appeals = data.appeals || [];
        renderAppeals();
      }).catch(function (error) { flash(error.message, "err"); })
      .finally(function () { setBusy("appeals", false); });
  }

  function renderAppeals() {
    var body = $("#appealTableBody");
    if (!body) return;
    $("#appealCount").textContent = "Всего: " + state.appeals.length;
    body.innerHTML = state.appeals.length ? state.appeals.map(function (item) {
      return "<tr>" +
        '<td class="num">' + text(item.public_id) + "<br><span class=\"muted\">" + text(item.created_at.slice(0, 10)) + "</span></td>" +
        "<td>" + text(item.kind === "legal" ? "Юридическое лицо" : "Физическое лицо") + "<br><span class=\"muted\">" + text(item.name) + "</span></td>" +
        "<td>" + text(item.subject) + "</td>" +
        "<td>" + statusPill(item.status, true) + "</td>" +
        '<td><button class="btn btn-ghost btn-sm" type="button" data-appeal="' + item.id + '">Рассмотреть</button></td>' +
        "</tr>";
    }).join("") : '<tr><td colspan="5"><div class="table-empty">Обращений не найдено.</div></td></tr>';
  }

  function openAppeal(id) {
    var item = state.appeals.find(function (row) { return Number(row.id) === id; });
    if (!item) return;
    var attachments = [];
    try { attachments = JSON.parse(item.attachments || "[]"); } catch (error) { attachments = []; }
    var body =
      '<dl class="kv-list">' +
      "<div><dt>Обращение</dt><dd>" + text(item.public_id) + "</dd></div>" +
      "<div><dt>Заявитель</dt><dd>" + text(item.name) + "</dd></div>" +
      "<div><dt>Тип</dt><dd>" + text(item.kind === "legal" ? "Юридическое лицо" : "Физическое лицо") + "</dd></div>" +
      "<div><dt>E-mail</dt><dd>" + text(item.email) + "</dd></div>" +
      "<div><dt>Телефон</dt><dd>" + text(item.phone || "—") + "</dd></div>" +
      "<div><dt>Адрес</dt><dd>" + text(item.address) + "</dd></div>" +
      (item.org_name ? "<div><dt>Организация</dt><dd>" + text(item.org_name) + "</dd></div>" : "") +
      "</dl>" +
      '<h3 class="mt-20">' + text(item.subject) + "</h3>" +
      '<p class="mt-8" style="font-size:.84rem;line-height:1.6;white-space:pre-line">' + text(item.body) + "</p>" +
      (attachments.length ? '<div class="attachment-list">' + attachments.map(function (file) {
        return '<a href="' + text(file.url) + '" target="_blank" rel="noopener">' + text(file.name) + "</a>";
      }).join("") + "</div>" : "") +
      '<div class="field mt-20"><label for="appealDialogStatus">Статус</label>' +
      '<select id="appealDialogStatus">' +
      options({ in_progress: "В работе", answered: "Ответ подготовлен", rejected: "Отклонить" }, item.status === "answered" ? "answered" : (item.status === "rejected" ? "rejected" : "in_progress")) +
      "</select></div>" +
      '<div class="field mt-14"><label for="appealDialogAnswer">Текст ответа</label>' +
      '<textarea id="appealDialogAnswer" style="min-height:130px">' + text(item.answer || "") + "</textarea></div>";
    var node = dialog("appealDialog", "Обращение " + item.public_id, body,
      '<button class="btn btn-ghost" type="button" data-dialog-close>Закрыть</button>' +
      '<button class="btn btn-primary" type="button" id="appealDialogSave">Сохранить ответ</button>');
    openDialog(node);
    $("#appealDialogSave").addEventListener("click", function () {
      var button = this;
      button.disabled = true;
      api.post("/api/appeals/" + item.id + "/reply", {
        status: $("#appealDialogStatus").value,
        answer: $("#appealDialogAnswer").value.trim()
      }).then(function () {
        closeDialog(node);
        toast("Ответ по обращению сохранён");
        loadAppeals();
      }).catch(function (error) { toast(error.message, "error"); })
        .finally(function () { button.disabled = false; });
    });
  }

  /* ------------------------------------------------------------------ */
  /* Новости                                                            */
  /* ------------------------------------------------------------------ */
  function loadNews() {
    if (!can("news")) return;
    setBusy("news", true);
    api.get("/api/news?limit=200").then(function (data) {
      state.news = data.news || [];
      renderNews();
    }).catch(function (error) { flash(error.message, "err"); })
      .finally(function () { setBusy("news", false); });
  }

  function renderNews() {
    var list = $("#newsList");
    if (!list) return;
    list.innerHTML = state.news.length ? state.news.map(function (item) {
      return '<button type="button" data-news-edit="' + item.id + '">' +
        text(item.title) + "<span>" + text(item.published_at || "без даты") + " · " +
        text(item.status === "published" ? "опубликовано" : item.status === "draft" ? "черновик" : "архив") + "</span></button>";
    }).join("") : '<div class="table-empty">Новостей нет.</div>';
  }

  function fillNewsForm(item) {
    $("#newsFormId").value = item ? item.id : "";
    $("#newsTitle").value = item ? item.title || "" : "";
    $("#newsCategory").value = item ? item.category || "" : "";
    $("#newsPublished").value = item ? (item.published_at || "").slice(0, 10) : new Date().toISOString().slice(0, 10);
    $("#newsExcerpt").value = item ? item.excerpt || "" : "";
    $("#newsBody").value = item ? item.body || "" : "";
    $("#newsImage").value = item ? item.image || "" : "";
    $("#newsStatus").value = item ? item.status || "published" : "published";
    $("#newsFormTitle").textContent = item ? "Редактирование новости" : "Новая новость";
    $("#newsDelete").disabled = !item;
    $("#newsArchive").disabled = !item;
    $("#newsMessage").hidden = true;
  }

  function submitNews(event) {
    event.preventDefault();
    var id = $("#newsFormId").value;
    var payload = {
      title: $("#newsTitle").value.trim(),
      category: $("#newsCategory").value.trim(),
      published_at: $("#newsPublished").value,
      excerpt: $("#newsExcerpt").value.trim(),
      body: $("#newsBody").value.trim(),
      image: $("#newsImage").value.trim(),
      status: $("#newsStatus").value
    };
    var request = id ? api.put("/api/news/" + id, payload) : api.post("/api/news", payload);
    request.then(function () {
      $("#newsMessage").className = "form-message ok";
      $("#newsMessage").hidden = false;
      $("#newsMessage").textContent = "Новость сохранена.";
      toast("Новость сохранена");
      loadNews();
      if (!id) fillNewsForm(null);
    }).catch(function (error) {
      $("#newsMessage").className = "form-message err";
      $("#newsMessage").hidden = false;
      $("#newsMessage").textContent = error.message;
    });
  }

  /* ------------------------------------------------------------------ */
  /* Прейскурант                                                        */
  /* ------------------------------------------------------------------ */
  function loadPrices() {
    if (!can("prices")) return;
    setBusy("prices", true);
    api.get("/api/prices").then(function (data) {
      state.prices = data.prices || [];
      renderPrices();
    }).catch(function (error) { flash(error.message, "err"); })
      .finally(function () { setBusy("prices", false); });
  }

  function renderPrices() {
    var list = $("#priceList");
    if (!list) return;
    list.innerHTML = state.prices.length ? state.prices.map(function (item) {
      return '<button type="button" data-price-edit="' + item.id + '">' +
        text(item.name) + "<span>" + text(item.category || "без категории") + " · " + text(item.total || item.price || "") + "</span></button>";
    }).join("") : '<div class="table-empty">Позиций нет.</div>';
  }

  function fillPriceForm(item) {
    $("#priceFormId").value = item ? item.id : "";
    $("#priceCode").value = item ? item.code || "" : "";
    $("#priceName").value = item ? item.name || "" : "";
    $("#priceCategory").value = item ? item.category || "" : "";
    $("#priceValue").value = item ? item.price || "" : "";
    $("#priceMaterials").value = item ? item.materials || "" : "";
    $("#priceTotal").value = item ? item.total || "" : "";
    $("#priceFormTitle").textContent = item ? "Редактирование услуги" : "Новая услуга";
    $("#priceDelete").disabled = !item;
    $("#priceMessage").hidden = true;
  }

  function submitPrice(event) {
    event.preventDefault();
    var id = $("#priceFormId").value;
    var payload = {
      code: $("#priceCode").value.trim(),
      name: $("#priceName").value.trim(),
      category: $("#priceCategory").value.trim(),
      price: $("#priceValue").value.trim(),
      materials: $("#priceMaterials").value.trim(),
      total: $("#priceTotal").value.trim()
    };
    var request = id ? api.put("/api/prices/" + id, payload) : api.post("/api/prices", payload);
    request.then(function () {
      toast("Позиция прейскуранта сохранена");
      loadPrices();
      if (!id) fillPriceForm(null);
    }).catch(function (error) {
      $("#priceMessage").className = "form-message err";
      $("#priceMessage").hidden = false;
      $("#priceMessage").textContent = error.message;
    });
  }

  /* ------------------------------------------------------------------ */
  /* Врачи                                                              */
  /* ------------------------------------------------------------------ */
  function loadDoctors() {
    if (!can("doctors")) return;
    setBusy("doctors", true);
    api.get("/api/doctors").then(function (data) {
      state.doctors = data.doctors || [];
      renderDoctors();
    }).catch(function (error) { flash(error.message, "err"); })
      .finally(function () { setBusy("doctors", false); });
  }

  function renderDoctors() {
    var list = $("#doctorList");
    if (!list) return;
    list.innerHTML = state.doctors.length ? state.doctors.map(function (item) {
      return '<button type="button" data-doctor-edit="' + item.id + '">' +
        text(item.full_name) + "<span>" + text(item.specialty) + " · " + text(item.department) +
        (Number(item.active) ? "" : " · скрыт") + "</span></button>";
    }).join("") : '<div class="table-empty">Специалистов нет.</div>';
  }

  function fillDoctorForm(item) {
    $("#doctorFormId").value = item ? item.id : "";
    $("#doctorName").value = item ? item.full_name || "" : "";
    $("#doctorSpecialty").value = item ? item.specialty || "" : "Врач-дерматовенеролог";
    $("#doctorDepartment").value = item ? item.department || "" : "";
    $("#doctorRoom").value = item ? item.room || "" : "";
    $("#doctorPhoto").value = item ? item.photo || "" : "";
    $("#doctorActive").checked = item ? Number(item.active) === 1 : true;
    $("#doctorFormTitle").textContent = item ? "Редактирование специалиста" : "Новый специалист";
    $("#doctorDelete").disabled = !item;
    $("#doctorMessage").hidden = true;
  }

  function submitDoctor(event) {
    event.preventDefault();
    var id = $("#doctorFormId").value;
    var payload = {
      full_name: $("#doctorName").value.trim(),
      specialty: $("#doctorSpecialty").value.trim(),
      department: $("#doctorDepartment").value.trim(),
      room: $("#doctorRoom").value.trim(),
      photo: $("#doctorPhoto").value.trim(),
      active: $("#doctorActive").checked
    };
    var request = id ? api.put("/api/doctors/" + id, payload) : api.post("/api/doctors", payload);
    request.then(function () {
      toast("Специалист сохранён");
      loadDoctors();
      if (!id) fillDoctorForm(null);
    }).catch(function (error) {
      $("#doctorMessage").className = "form-message err";
      $("#doctorMessage").hidden = false;
      $("#doctorMessage").textContent = error.message;
    });
  }

  /* ------------------------------------------------------------------ */
  /* Документы                                                          */
  /* ------------------------------------------------------------------ */
  function loadDocuments() {
    if (!can("documents")) return;
    setBusy("documents", true);
    api.get("/api/documents").then(function (data) {
      state.documents = data.documents || [];
      renderDocuments();
    }).catch(function (error) { flash(error.message, "err"); })
      .finally(function () { setBusy("documents", false); });
  }

  function renderDocuments() {
    var list = $("#docList");
    if (!list) return;
    list.innerHTML = state.documents.length ? state.documents.map(function (item) {
      return '<button type="button" data-doc-edit="' + item.id + '">' +
        text(item.title) + "<span>" + text(item.category || "без категории") + " · " + text(item.year || "") + "</span></button>";
    }).join("") : '<div class="table-empty">Документов нет.</div>';
  }

  function fillDocForm(item) {
    $("#docFormId").value = item ? item.id : "";
    $("#docTitle").value = item ? item.title || "" : "";
    $("#docCategory").value = item ? item.category || "" : "";
    $("#docYear").value = item ? item.year || "" : "";
    $("#docUrl").value = item ? item.file_url || "" : "";
    $("#docFormTitle").textContent = item ? "Редактирование документа" : "Новый документ";
    $("#docDelete").disabled = !item;
    $("#docMessage").hidden = true;
  }

  function submitDocument(event) {
    event.preventDefault();
    var id = $("#docFormId").value;
    var payload = {
      title: $("#docTitle").value.trim(),
      category: $("#docCategory").value.trim(),
      year: $("#docYear").value.trim(),
      file_url: $("#docUrl").value.trim()
    };
    var request = id ? api.put("/api/documents/" + id, payload) : api.post("/api/documents", payload);
    request.then(function () {
      toast("Документ сохранён");
      loadDocuments();
      if (!id) fillDocForm(null);
    }).catch(function (error) {
      $("#docMessage").className = "form-message err";
      $("#docMessage").hidden = false;
      $("#docMessage").textContent = error.message;
    });
  }

  /* ------------------------------------------------------------------ */
  /* Пользователи                                                       */
  /* ------------------------------------------------------------------ */
  function loadUsers() {
    if (!can("users")) return;
    setBusy("users", true);
    api.get("/api/users").then(function (data) {
      state.users = data.users || [];
      renderUsers();
    }).catch(function (error) { flash(error.message, "err"); })
      .finally(function () { setBusy("users", false); });
  }

  function renderUsers() {
    var body = $("#usersTableBody");
    if (!body) return;
    body.innerHTML = state.users.map(function (item) {
      return "<tr>" +
        "<td><strong>" + text(item.full_name) + "</strong><br><span class=\"muted\">" + text(item.email) + "</span></td>" +
        "<td>Главный Администратор</td>" +
        "<td>" + (item.status === "active" ? '<span class="status-pill status-done">Активна</span>' : '<span class="status-pill status-rejected">Заблокирована</span>') + "</td>" +
        '<td class="num">' + text(item.last_login || "—") + "</td>" +
        '<td><div class="actions">' +
        '<button class="btn btn-ghost btn-sm" type="button" data-user-edit="' + item.id + '">Изменить</button>' +
        '<button class="btn btn-ghost btn-sm" type="button" data-user-reset="' + item.id + '">Пароль</button>' +
        (Number(item.id) === Number(state.user.id) ? "" : (item.status === "active"
          ? '<button class="btn btn-ghost btn-sm" type="button" data-user-block="' + item.id + '">Блокировать</button>'
          : '<button class="btn btn-ghost btn-sm" type="button" data-user-unblock="' + item.id + '">Разблокировать</button>')) +
        "</div></td></tr>";
    }).join("");
  }

  function openUserDialog(item) {
    var isEdit = Boolean(item);
    var body =
      '<div class="field"><label for="userEmail">E-mail</label><input id="userEmail" type="email" value="' +
      text(isEdit ? item.email : "") + '"' + (isEdit ? " readonly" : "") + "></div>" +
      '<div class="field mt-14"><label for="userFullName">ФИО</label><input id="userFullName" value="' +
      text(isEdit ? item.full_name : "") + '"></div>' +
      '<div class="field mt-14"><label for="userPhone">Телефон</label><input id="userPhone" value="' +
      text(isEdit ? item.phone || "" : "") + '"></div>' +
      '<div class="field mt-14"><label>Роль</label><input value="Главный Администратор" readonly></div>' +
      (isEdit ? '<div class="field mt-14"><label for="userStatus">Статус</label><select id="userStatus">' +
        '<option value="active"' + (item.status === "active" ? " selected" : "") + '>Активна</option>' +
        '<option value="blocked"' + (item.status === "blocked" ? " selected" : "") + '>Заблокирована</option>' +
        "</select></div>" :
        '<div class="field mt-14"><label for="userPassword">Пароль (не менее 8 символов)</label>' +
        '<input id="userPassword" type="text" placeholder="Оставьте пустым — сгенерируется автоматически"></div>');
    var node = dialog("userDialog", isEdit ? "Учётная запись" : "Новый администратор", body,
      '<button class="btn btn-ghost" type="button" data-dialog-close>Отмена</button>' +
      '<button class="btn btn-primary" type="button" id="userDialogSave">Сохранить</button>');
    openDialog(node);
    $("#userDialogSave").addEventListener("click", function () {
      var button = this;
      button.disabled = true;
      var payload = {
        full_name: $("#userFullName").value.trim(),
        phone: $("#userPhone").value.trim()
      };
      var request;
      if (isEdit) {
        payload.status = $("#userStatus").value;
        request = api.patch("/api/users/" + item.id, payload);
      } else {
        payload.email = $("#userEmail").value.trim();
        payload.password = $("#userPassword").value.trim();
        request = api.post("/api/users", payload);
      }
      request.then(function (data) {
        closeDialog(node);
        if (!isEdit && data.password) {
          toast("Пользователь создан. Пароль: " + data.password);
        } else {
          toast("Учётная запись сохранена");
        }
        loadUsers();
      }).catch(function (error) { toast(error.message, "error"); })
        .finally(function () { button.disabled = false; });
    });
  }

  /* ------------------------------------------------------------------ */
  /* Аудит                                                              */
  /* ------------------------------------------------------------------ */
  function loadAudit() {
    if (!can("audit")) return;
    setBusy("audit", true);
    var limit = $("#auditLimit") ? $("#auditLimit").value : "100";
    api.get("/api/audit?limit=" + encodeURIComponent(limit)).then(function (data) {
      state.audit = data.audit || [];
      renderAudit();
    }).catch(function (error) { flash(error.message, "err"); })
      .finally(function () { setBusy("audit", false); });
  }

  function renderAudit() {
    var body = $("#auditTableBody");
    if (!body) return;
    body.innerHTML = state.audit.length ? state.audit.map(function (item) {
      return "<tr>" +
        '<td class="num">' + text(formatDateTime(item.created_at)) + "</td>" +
        "<td>" + text(item.user_email || "—") + "</td>" +
        "<td>" + text(item.action) + "</td>" +
        "<td>" + text(item.entity || "") + (item.entity_id ? " #" + text(item.entity_id) : "") + "</td>" +
        "<td>" + text(item.details || "") + "</td>" +
        '<td class="num">' + text(item.ip || "") + "</td>" +
        "</tr>";
    }).join("") : '<tr><td colspan="6"><div class="table-empty">Записей нет.</div></td></tr>';
  }

  /* ------------------------------------------------------------------ */
  /* Профиль                                                            */
  /* ------------------------------------------------------------------ */
  function profileMessage(id, message, type) {
    var box = document.getElementById(id);
    if (!box) return;
    box.className = "form-message " + (type || "ok");
    box.hidden = false;
    box.textContent = message;
  }

  function loadProfile() {
    if (!can("profile")) return;
    var email = (state.user && state.user.email) || "";
    var current = $("#profileCurrentEmail");
    if (current) current.textContent = email || "—";
    if ($("#profileEmail")) $("#profileEmail").value = email;
    ["profileEmailPassword", "profileCurrentPassword", "profileNewPassword",
      "profileConfirmPassword"].forEach(function (id) {
      var input = document.getElementById(id);
      if (input) input.value = "";
    });
  }

  function submitProfileEmail(event) {
    event.preventDefault();
    var email = $("#profileEmail").value.trim();
    var password = $("#profileEmailPassword").value;
    if (!email) {
      profileMessage("profileEmailMessage", "Укажите новый e-mail", "err");
      return;
    }
    if (!password) {
      profileMessage("profileEmailMessage", "Введите текущий пароль для подтверждения", "err");
      return;
    }
    var button = $("#profileEmailForm").querySelector('button[type="submit"]');
    button.disabled = true;
    api.patch("/api/account/email", { email: email, password: password })
      .then(function (data) {
        var newEmail = data.email || email;
        if (state.user) state.user.email = newEmail;
        if (api.state.user) api.state.user.email = newEmail;
        $("#profileEmailPassword").value = "";
        $("#profileCurrentEmail").textContent = newEmail;
        $("#profileEmail").value = newEmail;
        if (window.GOKKV_PORTAL) window.GOKKV_PORTAL.refreshAccount();
        profileMessage("profileEmailMessage",
          "E-mail изменён. Для входа используйте " + newEmail, "ok");
      })
      .catch(function (error) {
        profileMessage("profileEmailMessage", error.message, "err");
      })
      .finally(function () { button.disabled = false; });
  }

  function submitProfilePassword(event) {
    event.preventDefault();
    var current = $("#profileCurrentPassword").value;
    var next = $("#profileNewPassword").value;
    var confirm = $("#profileConfirmPassword").value;
    if (next.length < 8) {
      profileMessage("profilePasswordMessage", "Новый пароль должен быть не менее 8 символов", "err");
      return;
    }
    if (next !== confirm) {
      profileMessage("profilePasswordMessage", "Новый пароль и подтверждение не совпадают", "err");
      return;
    }
    if (current === next) {
      profileMessage("profilePasswordMessage", "Новый пароль должен отличаться от текущего", "err");
      return;
    }
    var button = $("#profilePasswordForm").querySelector('button[type="submit"]');
    button.disabled = true;
    api.post("/api/account/password", {
      current_password: current,
      new_password: next,
      confirm_password: confirm
    }).then(function () {
      $("#profileCurrentPassword").value = "";
      $("#profileNewPassword").value = "";
      $("#profileConfirmPassword").value = "";
      profileMessage("profilePasswordMessage",
        "Пароль изменён. Остальные сеансы завершены, текущий остаётся активным.", "ok");
    }).catch(function (error) {
      profileMessage("profilePasswordMessage", error.message, "err");
    }).finally(function () { button.disabled = false; });
  }

  /* ------------------------------------------------------------------ */
  /* Настройки                                                          */
  /* ------------------------------------------------------------------ */
  function loadSettings() {
    if (!can("settings")) return;
    setBusy("settings", true);
    api.get("/api/settings").then(function (data) {
      var settings = data.settings || {};
      $$("[data-setting-key]").forEach(function (input) {
        var key = input.getAttribute("data-setting-key");
        if (settings[key] != null) input.value = settings[key];
      });
    }).catch(function (error) { flash(error.message, "err"); })
      .finally(function () { setBusy("settings", false); });
  }

  function submitSettings(event) {
    event.preventDefault();
    var payload = {};
    $$("[data-setting-key]").forEach(function (input) {
      payload[input.getAttribute("data-setting-key")] = input.value;
    });
    api.put("/api/settings", payload).then(function () {
      toast("Настройки сохранены");
    }).catch(function (error) { flash(error.message, "err"); });
  }

  /* ------------------------------------------------------------------ */
  /* Обработчики                                                        */
  /* ------------------------------------------------------------------ */
  document.addEventListener("click", function (event) {
    var nav = event.target.closest("[data-staff-nav]");
    if (nav) { showSection(nav.getAttribute("data-staff-nav")); return; }
    var appeal = event.target.closest("[data-appeal]");
    if (appeal) { openAppeal(Number(appeal.getAttribute("data-appeal"))); return; }
    var news = event.target.closest("[data-news-edit]");
    if (news) {
      var newsItem = state.news.find(function (row) { return Number(row.id) === Number(news.getAttribute("data-news-edit")); });
      fillNewsForm(newsItem);
      return;
    }
    var price = event.target.closest("[data-price-edit]");
    if (price) {
      var priceItem = state.prices.find(function (row) { return Number(row.id) === Number(price.getAttribute("data-price-edit")); });
      fillPriceForm(priceItem);
      return;
    }
    var doctor = event.target.closest("[data-doctor-edit]");
    if (doctor) {
      var doctorItem = state.doctors.find(function (row) { return Number(row.id) === Number(doctor.getAttribute("data-doctor-edit")); });
      fillDoctorForm(doctorItem);
      return;
    }
    var doc = event.target.closest("[data-doc-edit]");
    if (doc) {
      var docItem = state.documents.find(function (row) { return Number(row.id) === Number(doc.getAttribute("data-doc-edit")); });
      fillDocForm(docItem);
      return;
    }
    var userEdit = event.target.closest("[data-user-edit]");
    if (userEdit) {
      var userItem = state.users.find(function (row) { return Number(row.id) === Number(userEdit.getAttribute("data-user-edit")); });
      openUserDialog(userItem);
      return;
    }
    var userBlock = event.target.closest("[data-user-block]");
    if (userBlock) {
      if (!window.confirm("Заблокировать учётную запись? Сеансы будут завершены.")) return;
      api.del("/api/users/" + userBlock.getAttribute("data-user-block")).then(function () {
        toast("Учётная запись заблокирована");
        loadUsers();
      }).catch(function (error) { toast(error.message, "error"); });
      return;
    }
    var userUnblock = event.target.closest("[data-user-unblock]");
    if (userUnblock) {
      if (!window.confirm("Разблокировать учётную запись?")) return;
      api.patch("/api/users/" + userUnblock.getAttribute("data-user-unblock"), { status: "active" }).then(function () {
        toast("Учётная запись разблокирована");
        loadUsers();
      }).catch(function (error) { toast(error.message, "error"); });
      return;
    }
    var reset = event.target.closest("[data-user-reset]");
    if (reset) {
      var password = window.prompt("Новый пароль (не менее 8 символов):");
      if (password === null) return;
      api.post("/api/users/" + reset.getAttribute("data-user-reset") + "/reset-password", { password: password })
        .then(function (data) { toast("Пароль изменён: " + data.password); })
        .catch(function (error) { toast(error.message, "error"); });
    }
  });

  /* фильтры и кнопки */
  if ($("#appealStatusFilter")) {
    $("#appealStatusFilter").addEventListener("change", loadAppeals);
    $("#appealRefresh").addEventListener("click", loadAppeals);
  }
  if ($("#auditLimit")) $("#auditLimit").addEventListener("change", loadAudit);
  if ($("#userCreate")) $("#userCreate").addEventListener("click", function () { openUserDialog(null); });

  if ($("#newsForm")) {
    $("#newsForm").addEventListener("submit", submitNews);
    $("#newsNew").addEventListener("click", function () { fillNewsForm(null); });
    $("#newsDelete").addEventListener("click", function () {
      var id = $("#newsFormId").value;
      if (!id || !window.confirm("Удалить новость без возможности восстановления?")) return;
      api.del("/api/news/" + id).then(function () {
        toast("Новость удалена"); fillNewsForm(null); loadNews();
      }).catch(function (error) { toast(error.message, "error"); });
    });
    $("#newsArchive").addEventListener("click", function () {
      var id = $("#newsFormId").value;
      if (!id) return;
      api.post("/api/news/" + id + "/archive", {}).then(function () {
        toast("Новость перенесена в архив"); loadNews();
      }).catch(function (error) { toast(error.message, "error"); });
    });
  }

  if ($("#priceForm")) {
    $("#priceForm").addEventListener("submit", submitPrice);
    $("#priceNew").addEventListener("click", function () { fillPriceForm(null); });
    $("#priceDelete").addEventListener("click", function () {
      var id = $("#priceFormId").value;
      if (!id || !window.confirm("Удалить позицию прейскуранта?")) return;
      api.del("/api/prices/" + id).then(function () {
        toast("Позиция удалена"); fillPriceForm(null); loadPrices();
      }).catch(function (error) { toast(error.message, "error"); });
    });
  }

  if ($("#doctorForm")) {
    $("#doctorForm").addEventListener("submit", submitDoctor);
    $("#doctorNew").addEventListener("click", function () { fillDoctorForm(null); });
    $("#doctorDelete").addEventListener("click", function () {
      var id = $("#doctorFormId").value;
      if (!id || !window.confirm("Скрыть специалиста с сайта?")) return;
      api.del("/api/doctors/" + id).then(function () {
        toast("Специалист скрыт"); fillDoctorForm(null); loadDoctors();
      }).catch(function (error) { toast(error.message, "error"); });
    });
  }

  if ($("#docForm")) {
    $("#docForm").addEventListener("submit", submitDocument);
    $("#docNew").addEventListener("click", function () { fillDocForm(null); });
    $("#docDelete").addEventListener("click", function () {
      var id = $("#docFormId").value;
      if (!id || !window.confirm("Удалить документ?")) return;
      api.del("/api/documents/" + id).then(function () {
        toast("Документ удалён"); fillDocForm(null); loadDocuments();
      }).catch(function (error) { toast(error.message, "error"); });
    });
  }

  if ($("#profileEmailForm")) $("#profileEmailForm").addEventListener("submit", submitProfileEmail);
  if ($("#profilePasswordForm")) $("#profilePasswordForm").addEventListener("submit", submitProfilePassword);
  if ($("#settingsForm")) $("#settingsForm").addEventListener("submit", submitSettings);

  /* ------------------------------------------------------------------ */
  /* Запуск                                                             */
  /* ------------------------------------------------------------------ */
  function applyRole() {
    $("#staffName").textContent = state.user.full_name || state.user.email;
    $("#staffRole").textContent = "Главный Администратор";
    $$("[data-staff-nav]").forEach(function (button) {
      var section = button.getAttribute("data-staff-nav");
      button.hidden = !can(section);
    });
    $$("[data-staff-section]").forEach(function (section) {
      if (!can(section.getAttribute("data-staff-section"))) section.remove();
    });
    var hash = (location.hash || "").replace("#", "");
    showSection(can(hash) ? hash : "overview");
  }

  document.addEventListener("gokkv:auth", function (event) {
    var user = event.detail && event.detail.user;
    if (!user) {
      location.href = "login.html?next=admin.html";
      return;
    }
    if (user.role !== "admin") {
      location.href = "login.html?next=admin.html";
      return;
    }
    state.user = user;
    applyRole();
  });
})();
