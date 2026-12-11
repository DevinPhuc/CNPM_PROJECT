/**
 * Tìm kiếm nâng cao AND/OR thuần JavaScript cho dữ liệu đã tải vào Map.
 * Dùng chung được ở trình duyệt (window.JewelsAdvancedSearch) và Node (require).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.JewelsAdvancedSearch = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // Map khóa theo khóa chính; bản ghi trùng khóa không ghi đè lẫn nhau về mặt hiển thị.
  function toRecordMap(records) {
    const map = new Map();
    (records || []).forEach((record) => {
      if (record && record.id !== undefined && record.id !== null) map.set(record.id, record);
    });
    return map;
  }

  function normText(value) {
    return String(value == null ? "" : value).trim().toLowerCase();
  }

  function stockBucket(stock) {
    const n = Number(stock) || 0;
    if (n <= 0) return "out";
    if (n <= 5) return "low";
    return "in";
  }

  // Chỉ đưa vào những điều kiện có giá trị hợp lệ; điều kiện trống bị bỏ qua.
  function buildConditions(query) {
    const q = query || {};
    const conditions = [];

    const keyword = normText(q.keyword);
    if (keyword) {
      const productKeyword = keyword.replace(/^#/, "");
      conditions.push(
        (p) =>
          normText(p.name).includes(keyword) ||
          normText(`PRO-${p.id}`).includes(productKeyword)
      );
    }

    if (q.categoryId !== "" && q.categoryId != null) {
      conditions.push((p) => String(p.categoryId) === String(q.categoryId));
    }

    const material = normText(q.material);
    if (material) {
      conditions.push((p) =>
        (p.variants || []).some((v) => normText(v.material) === material)
      );
    }

    const priceMax = Number(q.priceMax);
    if (q.priceMax !== "" && q.priceMax != null && Number.isFinite(priceMax) && priceMax >= 0) {
      conditions.push((p) => Number(p.price) <= priceMax);
    }

    if (q.stockStatus) {
      conditions.push((p) => stockBucket(p.stock) === q.stockStatus);
    }

    const status = normText(q.status);
    if (status) {
      conditions.push((p) => normText(p.status) === status);
    }

    return conditions;
  }

  // AND mặc định: every(); OR: some(). Không điều kiện nào -> trả toàn bộ.
  function filterRecords(records, query, mode) {
    const list = Array.from(records || []);
    const conditions = buildConditions(query);
    if (conditions.length === 0) return list;
    const isAnd = mode !== "OR";
    return list.filter((record) =>
      isAnd
        ? conditions.every((test) => test(record))
        : conditions.some((test) => test(record))
    );
  }

  return { toRecordMap, buildConditions, filterRecords };
});
