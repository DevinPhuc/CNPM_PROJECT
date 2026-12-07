/**
 * Chuyển dữ liệu Excel (.xlsx) thành payload cho API nhân viên / khách hàng.
 * Không phụ thuộc DOM hay XLSX để có thể kiểm thử bằng Node.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.JewelsImport = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const HEADER_ALIASES = {
    staff: {
      name: ["ho va ten", "ho ten", "ten", "nhan vien", "ten nhan vien", "name", "full name", "employee"],
      email: ["email", "e-mail", "dia chi email", "mail"],
      phone: ["so dien thoai", "dien thoai", "sdt", "so dt", "phone", "mobile"],
      position: ["chuc vu", "vi tri", "position", "role"],
      address: ["dia chi lam viec", "dia chi", "address", "work address"],
      status: ["trang thai", "status"],
    },
    customers: {
      name: ["ho va ten", "ho ten", "ten", "khach hang", "ten khach hang", "name", "full name", "customer"],
      email: ["email", "e-mail", "dia chi email", "mail"],
      phone: ["so dien thoai", "dien thoai", "sdt", "so dt", "phone", "mobile"],
      dob: ["ngay sinh", "dob", "birthday", "date of birth", "birth date"],
      address: ["dia chi giao hang", "dia chi", "address", "shipping address"],
      status: ["trang thai", "status"],
    },
  };

  const FIELD_LABELS = {
    name: "Họ và tên",
    email: "Email",
    phone: "Số điện thoại",
    position: "Chức vụ",
    dob: "Ngày sinh",
    address: "Địa chỉ",
    status: "Trạng thái",
  };

  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const CUSTOMER_EMAIL_RE = /^[a-z0-9._%+-]+@gmail\.com$/;

  function text(value) {
    if (value === null || value === undefined) return "";
    return String(value).trim();
  }

  function key(value) {
    return text(value)
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/đ/g, "d")
      .replace(/\([^)]*\)/g, " ")
      .replace(/[*:]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function pad2(n) {
    return String(n).padStart(2, "0");
  }

  function validDate(year, month, day) {
    const dt = new Date(Date.UTC(year, month - 1, day));
    if (
      dt.getUTCFullYear() !== year ||
      dt.getUTCMonth() + 1 !== month ||
      dt.getUTCDate() !== day
    ) {
      return "";
    }
    return `${year}-${pad2(month)}-${pad2(day)}`;
  }

  function fromExcelSerial(serial) {
    // 25569 = số serial của 1970-01-01 trong Excel.
    const ms = Math.round((Number(serial) - 25569) * 86400 * 1000);
    const dt = new Date(ms);
    if (isNaN(dt.getTime())) return "";
    return validDate(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
  }

  function normalizeDob(value) {
    if (value instanceof Date && !isNaN(value.getTime())) {
      return validDate(value.getFullYear(), value.getMonth() + 1, value.getDate());
    }
    const raw = text(value);
    if (!raw) return "";
    if (/^\d{5}(\.\d+)?$/.test(raw)) return fromExcelSerial(raw);

    if (/T\d{2}:\d{2}/.test(raw)) {
      const dt = new Date(raw);
      if (!isNaN(dt.getTime())) {
        return validDate(dt.getFullYear(), dt.getMonth() + 1, dt.getDate());
      }
    }

    const iso = raw.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
    if (iso) return validDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));

    const parts = raw.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/);
    if (parts) {
      const a = Number(parts[1]);
      const b = Number(parts[2]);
      let day = a;
      let month = b;
      if (b > 12 && a <= 12) {
        day = b;
        month = a;
      }
      // 15/01/1995 -> 15 tháng 1; 01/15/1995 -> 15 tháng 1.
      return validDate(Number(parts[3]), month, day);
    }
    return "";
  }

  function isAdultDob(dob) {
    const year = Number(dob.slice(0, 4));
    const maxYear = new Date().getFullYear() - 18;
    return year >= 1900 && year <= maxYear;
  }

  function normalizePosition(value) {
    const k = key(value);
    if (k.includes("quan tri")) return "Quản trị viên";
    if (k.includes("quan ly") || k.includes("manager")) return "Quản lý chi nhánh";
    if (k.includes("kho") || k.includes("warehouse")) return "Nhân viên kho";
    return "Nhân viên bán hàng";
  }

  function normalizeStaffStatus(value) {
    const k = key(value);
    if (/nghi|inactive|khoa|lock/.test(k)) return "Nghỉ việc";
    return "Làm việc";
  }

  function normalizeCustomerStatus(value) {
    const k = key(value);
    if (/khoa|inactive|lock|nghi/.test(k)) return "Khóa";
    return "Hoạt động";
  }

  function buildFieldIndex(headerRow, kind) {
    const aliases = HEADER_ALIASES[kind];
    const index = {};
    headerRow.forEach((cell, i) => {
      const header = key(cell);
      if (!header) return;
      Object.keys(aliases).forEach((field) => {
        if (index[field] === undefined && aliases[field].includes(header)) {
          index[field] = i;
        }
      });
    });
    return index;
  }

  function mapRows(rows, kind) {
    const aliases = HEADER_ALIASES[kind];
    if (!aliases) throw new Error("Loại nhập không hợp lệ.");

    const list = Array.isArray(rows) ? rows : [];
    let headerIdx = -1;
    let fieldIndex = {};
    const scanLimit = Math.min(list.length, 20);
    for (let i = 0; i < scanLimit; i++) {
      const row = list[i];
      if (!Array.isArray(row)) continue;
      const idx = buildFieldIndex(row, kind);
      if (idx.name !== undefined && idx.email !== undefined) {
        headerIdx = i;
        fieldIndex = idx;
        break;
      }
    }
    if (headerIdx === -1) {
      const firstIdx = list.findIndex(
        (row) => Array.isArray(row) && row.some((cell) => text(cell) !== "")
      );
      const idx = firstIdx === -1 ? {} : buildFieldIndex(list[firstIdx], kind);
      const missing = ["name", "email"].filter((f) => idx[f] === undefined);
      return { items: [], errors: [], missingHeaders: missing.length ? missing : ["name", "email"] };
    }

    const items = [];
    const errors = [];
    const seen = new Map();

    for (let i = headerIdx + 1; i < list.length; i++) {
      const row = list[i];
      if (!Array.isArray(row) || row.every((cell) => text(cell) === "")) continue;
      const rowNumber = i + 1;
      const get = (field) =>
        fieldIndex[field] === undefined ? "" : text(row[fieldIndex[field]]);

      const name = get("name");
      const email = get("email").toLowerCase();
      if (!name) {
        errors.push({ row: rowNumber, reason: "Thiếu họ và tên." });
        continue;
      }
      if (!EMAIL_RE.test(email)) {
        errors.push({ row: rowNumber, reason: "Email không hợp lệ." });
        continue;
      }
      if (kind === "customers" && !CUSTOMER_EMAIL_RE.test(email)) {
        errors.push({ row: rowNumber, reason: "Email khách hàng phải có đuôi @gmail.com." });
        continue;
      }
      if (seen.has(email)) {
        errors.push({
          row: rowNumber,
          reason: `Email trùng với dòng ${seen.get(email)} trong file.`,
        });
        continue;
      }

      const data = {
        name,
        email,
        phone: get("phone"),
        address: get("address"),
      };

      if (kind === "staff") {
        data.position = normalizePosition(get("position"));
        data.status = normalizeStaffStatus(get("status"));
      } else {
        const rawDobCell = fieldIndex.dob === undefined ? "" : row[fieldIndex.dob];
        const rawDob = text(rawDobCell);
        const dob = rawDob ? normalizeDob(rawDobCell) : "";
        if (rawDob && !dob) {
          errors.push({ row: rowNumber, reason: "Ngày sinh không hợp lệ (dd/mm/yyyy)." });
          continue;
        }
        if (dob && !isAdultDob(dob)) {
          errors.push({
            row: rowNumber,
            reason: `Ngày sinh phải từ năm ${new Date().getFullYear() - 18} trở về trước.`,
          });
          continue;
        }
        data.dob = dob || null;
        data.status = normalizeCustomerStatus(get("status"));
      }

      seen.set(email, rowNumber);
      items.push({ row: rowNumber, data });
    }

    return { items, errors, missingHeaders: [] };
  }

  return { mapRows, normalizeDob, FIELD_LABELS };
});
