/* ==========================================================================
   ГОККВД — форма электронных обращений.
   (страница электронных обращений удалена).
   ========================================================================== */
(function () {
  "use strict";

  var api = window.GOKKV_API;
  if (!api) return;

  var $ = function (selector, context) { return (context || document).querySelector(selector); };
  var $$ = function (selector, context) {
    return Array.prototype.slice.call((context || document).querySelectorAll(selector));
  };

  function setMessage(node, text, type, isHtml) {
    if (!node) return;
    node.className = "form-message " + (type || "ok");
    node.hidden = false;
    if (isHtml) node.innerHTML = text;
    else node.textContent = text;
  }

  function hideMessage(node) {
    if (node) node.hidden = true;
  }

  /* ------------------------------------------------------------------ */
  /* Электронные обращения                                              */
  /* ------------------------------------------------------------------ */
  var appealForm = $("#appealForm");
  if (appealForm) {
    var kindInputs = $$('input[name="appealKind"]');
    var legalFields = $("#legalFields");
    var fileInput = $("#appealFiles");
    var fileList = $("#appealFileList");
    var appealMessage = $("#appealMessage");
    var files = [];
    var MAX_FILE = 3 * 1024 * 1024;
    var MAX_TOTAL = 5 * 1024 * 1024;
    var ALLOWED = ["pdf", "jpg", "jpeg", "png", "doc", "docx", "txt"];

    function currentKind() {
      var checked = kindInputs.find(function (input) { return input.checked; });
      return checked ? checked.value : "physical";
    }

    function syncKind() {
      legalFields.hidden = currentKind() !== "legal";
    }
    kindInputs.forEach(function (input) { input.addEventListener("change", syncKind); });
    syncKind();

    function totalSize() {
      return files.reduce(function (sum, file) { return sum + file.size; }, 0);
    }

    function renderFiles() {
      fileList.innerHTML = files.map(function (file, index) {
        return '<div class="upload-item"><span>' + api.text(file.name) + " · " +
          (file.size / 1024).toFixed(0) + ' КБ</span>' +
          '<button type="button" data-remove-file="' + index + '">Удалить</button></div>';
      }).join("");
    }

    fileList.addEventListener("click", function (event) {
      var button = event.target.closest("[data-remove-file]");
      if (!button) return;
      files.splice(Number(button.getAttribute("data-remove-file")), 1);
      renderFiles();
    });

    function readFile(file) {
      return new Promise(function (resolve, reject) {
        var reader = new FileReader();
        reader.onload = function () {
          var result = String(reader.result || "");
          resolve({ name: file.name, size: file.size, data: result.split(",")[1] || "" });
        };
        reader.onerror = function () { reject(new Error("Не удалось прочитать файл " + file.name)); };
        reader.readAsDataURL(file);
      });
    }

    fileInput.addEventListener("change", function () {
      hideMessage(appealMessage);
      var selected = Array.prototype.slice.call(fileInput.files || []);
      fileInput.value = "";
      selected.forEach(function (file) {
        var ext = (file.name.split(".").pop() || "").toLowerCase();
        if (ALLOWED.indexOf(ext) === -1) {
          setMessage(appealMessage, "Недопустимый тип файла: " + file.name + ". Разрешены PDF, JPG, PNG, DOC, DOCX, TXT.", "err");
          return;
        }
        if (file.size > MAX_FILE) {
          setMessage(appealMessage, "Файл " + file.name + " превышает 3 МБ.", "err");
          return;
        }
        if (files.length >= 5) {
          setMessage(appealMessage, "Можно приложить не более 5 файлов.", "err");
          return;
        }
        if (totalSize() + file.size > MAX_TOTAL) {
          setMessage(appealMessage, "Общий размер вложений не должен превышать 5 МБ.", "err");
          return;
        }
        readFile(file).then(function (item) {
          files.push(item);
          renderFiles();
        }).catch(function (error) { setMessage(appealMessage, error.message, "err"); });
      });
    });

    appealForm.addEventListener("submit", function (event) {
      event.preventDefault();
      var button = appealForm.querySelector('button[type="submit"]');
      hideMessage(appealMessage);
      button.disabled = true;
      button.textContent = "Отправляем…";
      api.post("/api/appeals", {
        kind: currentKind(),
        name: $("#appealName").value.trim(),
        address: $("#appealAddress").value.trim(),
        phone: $("#appealPhone").value.trim(),
        email: $("#appealEmail").value.trim(),
        org_name: $("#appealOrgName") ? $("#appealOrgName").value.trim() : "",
        org_address: $("#appealOrgAddress") ? $("#appealOrgAddress").value.trim() : "",
        subject: $("#appealSubject").value.trim(),
        body: $("#appealBody").value.trim(),
        attachments: files.map(function (file) { return { name: file.name, data: file.data }; }),
        consent: $("#appealConsent").checked
      }).then(function (data) {
        setMessage(appealMessage,
          "<strong>Обращение " + api.text(data.public_id) + " зарегистрировано.</strong><br>" +
          "Ответ будет направлен на указанный вами e-mail.", "ok", true);
        appealForm.reset();
        files = [];
        renderFiles();
        syncKind();
        if (window.GOKKV_PORTAL) window.GOKKV_PORTAL.toast("Обращение зарегистрировано");
      }).catch(function (error) {
        setMessage(appealMessage, error.message, "err");
      }).finally(function () {
        button.disabled = false;
        button.textContent = "Отправить обращение";
      });
    });
  }
})();
