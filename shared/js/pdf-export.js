// Xuất nội dung HTML ra file PDF tải trực tiếp (không qua hộp thoại in).
// Dùng được ở trang thường và ở cửa sổ window.open() đã document.write().
(function () {
  const scriptUrl = (document.currentScript && document.currentScript.src) || "";
  const LIB_URL = scriptUrl
    ? new URL("vendor/html2pdf.bundle.min.js", scriptUrl).href
    : "../shared/js/vendor/html2pdf.bundle.min.js";

  function ensureLib() {
    if (window.html2pdf) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = LIB_URL;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error("Không tải được thư viện xuất PDF"));
      document.head.appendChild(s);
    });
  }

  function options(filename) {
    return {
      margin: [10, 10, 12, 10],
      filename,
      image: { type: "jpeg", quality: 0.98 },
      html2canvas: { scale: 2, useCORS: true, backgroundColor: "#ffffff", scrollY: 0 },
      jsPDF: { unit: "mm", format: "a4", orientation: "portrait" },
      pagebreak: { mode: ["css", "legacy"] },
    };
  }

  function render(element, filename, cleanup) {
    return ensureLib()
      .then(() => html2pdf().set(options(filename)).from(element).save())
      .catch((err) => {
        console.error(err);
        alert("Xuất PDF thất bại: " + err.message);
      })
      .finally(cleanup);
  }

  window.JewelsPdf = {
    // Xuất một phần tử đang hiển thị trên trang (hóa đơn, chi tiết đơn...).
    exportElement(element, filename) {
      if (!element) return Promise.reject(new Error("Không tìm thấy nội dung để xuất PDF"));
      const clone = element.cloneNode(true);
      clone.querySelectorAll(".no-print, button").forEach((n) => n.remove());
      const width = Math.max(element.getBoundingClientRect().width || 0, 760);
      const holder = document.createElement("div");
      holder.style.cssText =
        "position:fixed;left:-10000px;top:0;width:" + width + "px;background:#fff;";
      holder.appendChild(clone);
      document.body.appendChild(holder);
      return render(clone, filename, () => holder.remove());
    },

    // Xuất toàn bộ document hiện tại (dùng trong cửa sổ in riêng).
    exportBody(filename) {
      const hidden = [];
      document.querySelectorAll("button, .no-print").forEach((n) => {
        hidden.push([n, n.style.display]);
        n.style.display = "none";
      });
      return render(document.body, filename, () => {
        hidden.forEach(([n, display]) => (n.style.display = display));
      });
    },
  };
})();
