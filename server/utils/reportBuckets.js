"use strict";

// Tạo "cửa sổ thời gian" (buckets) cho bảng và biểu đồ báo cáo.
// mode: "month" | "quarter" | "year".
// Trả về { mode, unit, label, buckets, idxOf } — unit là đơn vị của cột hiển thị.
function buildQuarterBuckets(mode, { month, quarter, year } = {}, currentYear) {
  const clampYear = (y) => Math.min(Math.max(2000, Math.round(Number(y) || currentYear)), currentYear);
  let buckets = [];
  let label = "";
  let modeKey = "year";
  let unit = "year";
  let baseYear = currentYear;
  let baseMonth = 0;
  let baseQuarter = 0;

  if (mode === "month") {
    baseYear = clampYear(year);
    const m = Number(month);
    modeKey = "month";
    unit = "month";
    if (m >= 1 && m <= 12) {
      baseMonth = m;
      buckets = [`Tháng ${m}`];
      label = `Tháng ${m} năm ${baseYear}`;
    } else {
      buckets = Array.from({ length: 12 }, (_, i) => `Tháng ${i + 1}`);
      label = `Các tháng năm ${baseYear}`;
    }
  } else if (mode === "quarter") {
    baseYear = clampYear(year);
    modeKey = "quarter";
    // Quý = "all"/thiếu -> 4 cột quý của năm; quý 1..4 -> 3 tháng (hoặc 1 tháng) của quý
    const qNum = Math.round(Number(quarter));
    const allQuarters = !Number.isFinite(qNum) || qNum < 1 || qNum > 4;
    if (allQuarters) {
      unit = "quarter";
      buckets = ["Quý 1", "Quý 2", "Quý 3", "Quý 4"];
      label = `Các quý năm ${baseYear}`;
    } else {
      unit = "month";
      baseQuarter = qNum;
      const m = Number(month);
      if (m >= 1 && m <= 12) {
        baseMonth = m;
        buckets = [`Tháng ${m}`];
        label = `Tháng ${m} năm ${baseYear}`;
      } else {
        const start = (baseQuarter - 1) * 3 + 1;
        buckets = [start, start + 1, start + 2].map((x) => `Tháng ${x}`);
        label = `Quý ${baseQuarter} năm ${baseYear}`;
      }
    }
  } else {
    baseYear = clampYear(year);
    modeKey = "year";
    unit = "year";
    const last = Math.max(baseYear, currentYear);
    for (let y = baseYear; y <= last; y++) buckets.push(`Năm ${y}`);
    label = baseYear === currentYear ? `Năm ${currentYear}` : `Từ năm ${baseYear} đến năm ${currentYear}`;
  }

  // idxOf: map khóa ngày "YYYY-MM-DD" sang chỉ số cột, -1 nếu ngoài cửa sổ.
  const idxOf = (k) => {
    if (!k) return -1;
    const y = Number(k.slice(0, 4));
    const mo = Number(k.slice(5, 7));
    if (modeKey === "month") {
      if (baseMonth) return y === baseYear && mo === baseMonth ? 0 : -1;
      return y === baseYear ? mo - 1 : -1;
    }
    if (modeKey === "quarter") {
      if (y !== baseYear) return -1;
      if (!baseQuarter) return Math.floor((mo - 1) / 3);
      if (baseMonth) return mo === baseMonth ? 0 : -1;
      const start = (baseQuarter - 1) * 3 + 1;
      return mo >= start && mo <= start + 2 ? mo - start : -1;
    }
    return y >= baseYear && y <= Math.max(baseYear, currentYear) ? y - baseYear : -1;
  };

  return { mode: modeKey, unit, label, buckets, idxOf };
}

module.exports = { buildQuarterBuckets };
