/**
 * Jewels Admin Panel - Quản trị 10 chức năng kết nối Supabase
 */
(() => {
  "use strict";

  const ADMIN_SESSION_KEY = "jewels-admin-session";

  // Kiểm tra phiên đăng nhập admin (ưu tiên sessionStorage)
  let session = null;
  try {
    session = JSON.parse(
      sessionStorage.getItem(ADMIN_SESSION_KEY) ||
        localStorage.getItem(ADMIN_SESSION_KEY) ||
        "null",
    );
  } catch {}

  if (!session || !session.token) {
    sessionStorage.removeItem(ADMIN_SESSION_KEY);
    localStorage.removeItem(ADMIN_SESSION_KEY);
    window.location.replace("login.html");
    return;
  }

  // ---------- RBAC STATE ----------
  const ROLE_LABELS = {
    ADMIN: "Quản trị viên",
    SALES_STAFF: "Nhân viên bán hàng",
    WAREHOUSE_STAFF: "Nhân viên kho",
    CUSTOMER: "Khách hàng",
  };
  let permissions = Array.isArray(session.permissions)
    ? session.permissions
    : [];
  let scopes = session.scopes || {};

  const roleLabel = () =>
    ROLE_LABELS[(session.roles || [])[0]] || "Quản trị viên";

  function saveSession() {
    try {
      sessionStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(session));
      localStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(session));
    } catch {}
  }

  function logoutNow() {
    sessionStorage.removeItem(ADMIN_SESSION_KEY);
    localStorage.removeItem(ADMIN_SESSION_KEY);
    window.location.replace("login.html");
  }

  function applyIdentity() {
    const name = session.name || "Quản trị viên";
    const email = session.email || "admin@jewels.vn";
    const label = roleLabel();
    const nameEls = [
      "adminProfileName",
      "dropdownName",
      "topbarUserName",
      "topbarDropName",
    ];
    nameEls.forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.textContent = name;
    });
    ["adminProfileEmail", "dropdownEmail", "topbarDropEmail"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.textContent = email;
    });
    const topbarRole = document.getElementById("topbarUserRole");
    if (topbarRole) topbarRole.textContent = label;
    const dropRole = document.getElementById("topbarDropRole");
    if (dropRole) dropRole.textContent = label;
  }

  function showAdminAccountInvalidModal() {
    sessionStorage.removeItem(ADMIN_SESSION_KEY);
    localStorage.removeItem(ADMIN_SESSION_KEY);
    if (document.getElementById("adminAccountInvalidOverlay")) return;
    const overlay = document.createElement("div");
    overlay.id = "adminAccountInvalidOverlay";
    overlay.setAttribute("role", "alertdialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.style.cssText =
      "position:fixed;inset:0;z-index:999999;background:rgba(15,23,42,0.72);backdrop-filter:blur(4px);display:flex;align-items:center;justify-content:center;padding:20px;";
    overlay.innerHTML = `
      <div style="width:100%;max-width:400px;background:#ffffff;border-radius:16px;padding:28px 24px;text-align:center;box-shadow:0 24px 48px rgba(0,0,0,0.32);">
        <div style="width:54px;height:54px;border-radius:50%;background:#fee2e2;color:#dc2626;display:flex;align-items:center;justify-content:center;margin:0 auto 14px;font-size:26px;">⚠️</div>
        <h3 style="margin:0 0 10px;font-size:19px;font-weight:700;color:#0f172a;">Tài khoản không còn hiệu lực</h3>
        <p style="margin:0 0 22px;font-size:14px;color:#475569;line-height:1.5;">Phiên đăng nhập của bạn đã kết thúc. Vui lòng quay về trang đăng nhập.</p>
        <button type="button" id="adminAccountInvalidBackLoginBtn" style="width:100%;padding:12px 18px;border:none;border-radius:10px;background:#1d4e34;color:#ffffff;font-size:14px;font-weight:700;cursor:pointer;">Quay về trang đăng nhập</button>
      </div>
    `;
    document.body.appendChild(overlay);
    overlay
      .querySelector("#adminAccountInvalidBackLoginBtn")
      ?.addEventListener("click", () => {
        window.location.replace("login.html");
      });
  }

  // Fetches the live roles/permissions/scopes from the DB. Returns false when access is gone.
  async function refreshSession() {
    try {
      const res = await fetch("/api/admin/auth/me", {
        headers: { Authorization: "Bearer " + session.token },
      });
      if (res.status === 401 || res.status === 403) {
        const errData = await res.json().catch(() => ({}));
        if (errData.isLocked || errData.code === "ACCOUNT_LOCKED") {
          showAdminAccountInvalidModal();
          return false;
        }
        logoutNow();
        return false;
      }
      if (!res.ok) return false;
      const data = await res.json();
      session.roles = data.roles || [];
      session.permissions = data.permissions || [];
      session.scopes = data.scopes || {};
      if (data.user?.id) session.userId = data.user.id;
      if (data.user?.name) session.name = data.user.name;
      if (data.user?.email) session.email = data.user.email;
      permissions = session.permissions;
      scopes = session.scopes;
      saveSession();
      applyIdentity();
      applyPermissions();
      return true;
    } catch {
      return false;
    }
  }

  // Removes unauthorized nav items and module nodes; applies role scopes to the UI.
  function applyPermissions() {
    permissions = Array.isArray(session.permissions) ? session.permissions : [];
    scopes = session.scopes || {};

    document
      .querySelectorAll(".admin-nav-group[data-nav-group]")
      .forEach((grp) => {
        const grpKey = grp.getAttribute("data-nav-group");
        if (grpKey && !permissions.includes(grpKey)) grp.remove();
      });
    document.querySelectorAll(".admin-nav-item").forEach((item) => {
      const key = (item.getAttribute("href") || "").replace("#", "");
      if (!permissions.includes(key)) item.remove();
    });
    document.querySelectorAll(".admin-module").forEach((m) => {
      if (!permissions.includes(m.getAttribute("data-module"))) m.remove();
    });

    if (scopes.staffSelfOnly) {
      document.querySelector('[data-add="staff"]')?.remove();
      document.querySelector('[data-import="staff"]')?.remove();
      document.getElementById("staffImportInput")?.remove();
      ["email", "position", "status"].forEach((field) => {
        const el = document.querySelector(`#staffForm [name="${field}"]`);
        if (el) el.disabled = true;
      });
    }
    if (scopes.productStockOnly) {
      document.querySelector('[data-add="products"]')?.remove();
      document
        .querySelectorAll(
          "#productForm input, #productForm select, #productForm textarea",
        )
        .forEach((el) => {
          if (
            el.name !== "stock" &&
            el.name !== "id" &&
            el.name !== "variantId"
          ) {
            el.disabled = true;
          }
        });
    }
  }

  // Cập nhật thông tin profile trên sidebar và topbar
  applyIdentity();

  // 3. Xử lý nhấp vào avatar của admin để hiển thị menu đăng xuất & giao diện
  const setupAvatarDropdown = (triggerId, dropdownId, logoutBtnId) => {
    const trigger = document.getElementById(triggerId);
    const dropdown = document.getElementById(dropdownId);
    const logout = document.getElementById(logoutBtnId);

    if (trigger && dropdown) {
      trigger.addEventListener("click", (e) => {
        e.stopPropagation();
        const isHidden = dropdown.hasAttribute("hidden");
        document
          .querySelectorAll(".admin-profile-dropdown")
          .forEach((d) => d.setAttribute("hidden", ""));
        document
          .querySelectorAll(".topbar-avatar-wrap")
          .forEach((w) => w.classList.remove("is-open"));
        if (isHidden) {
          dropdown.removeAttribute("hidden");
          trigger.classList.add("is-open");
        }
      });
      dropdown.addEventListener("click", (e) => e.stopPropagation());
    }

    if (logout) {
      logout.addEventListener("click", () => {
        if (
          confirm("Bạn có chắc chắn muốn đăng xuất khỏi hệ thống quản trị?")
        ) {
          sessionStorage.removeItem(ADMIN_SESSION_KEY);
          localStorage.removeItem(ADMIN_SESSION_KEY);
          window.location.href = "login.html";
        }
      });
    }
  };

  setupAvatarDropdown(
    "adminProfileTrigger",
    "adminProfileDropdown",
    "dropdownLogoutBtn",
  );
  setupAvatarDropdown(
    "topbarAvatarTrigger",
    "topbarProfileDropdown",
    "topbarLogoutBtn",
  );

  document.addEventListener("click", () => {
    document
      .querySelectorAll(".admin-profile-dropdown")
      .forEach((d) => d.setAttribute("hidden", ""));
    document
      .querySelectorAll(".topbar-avatar-wrap")
      .forEach((w) => w.classList.remove("is-open"));
  });

  // ---------- IGNARA THEME ENGINE (LIGHT / DARK) + TOOLTIP + ANIMATIONS ----------
  const ADMIN_THEME_KEY = "jewels-admin-theme";
  const themeToggleBtn = document.getElementById("themeToggleBtn");
  let activeTipEl = null;

  function syncThemeUI(theme) {
    const isDark = theme === "dark";
    document.documentElement.setAttribute(
      "data-theme",
      isDark ? "dark" : "light",
    );
    if (themeToggleBtn) {
      themeToggleBtn.setAttribute("data-tip", isDark ? "Light  T" : "Dark  T");
      if (activeTipEl && activeTipEl._anchor === themeToggleBtn) {
        renderTipContent(activeTipEl, themeToggleBtn.getAttribute("data-tip"));
      }
    }
    document
      .querySelectorAll(".dropdown-theme-item[data-set-theme]")
      .forEach((btn) => {
        const btnTheme = btn.getAttribute("data-set-theme");
        btn.classList.toggle(
          "is-active",
          btnTheme === (isDark ? "dark" : "light"),
        );
      });
  }

  function applyAdminTheme(nextTheme, originEl) {
    const normalized = nextTheme === "dark" ? "dark" : "light";
    const current =
      document.documentElement.getAttribute("data-theme") === "dark"
        ? "dark"
        : "light";

    const commitTheme = () => {
      syncThemeUI(normalized);
      try {
        localStorage.setItem(ADMIN_THEME_KEY, normalized);
      } catch {}
    };

    if (themeToggleBtn && typeof themeToggleBtn.animate === "function") {
      const activeSvg =
        themeToggleBtn.querySelector(
          normalized === "dark" ? ".theme-icon-sun" : ".theme-icon-moon",
        ) || themeToggleBtn;
      activeSvg.animate(
        [
          { transform: "scale(0.68) rotate(-28deg)" },
          { transform: "scale(1) rotate(0deg)" },
        ],
        { duration: 520, easing: "cubic-bezier(0.34, 1.8, 0.64, 1)" },
      );
    }

    if (current === normalized) {
      commitTheme();
      return;
    }

    const reduceMotion =
      window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!document.startViewTransition || reduceMotion) {
      commitTheme();
      return;
    }

    const refEl = originEl || themeToggleBtn;
    const rect = refEl ? refEl.getBoundingClientRect() : null;
    const cx = rect ? rect.left + rect.width / 2 : window.innerWidth - 120;
    const cy = rect ? rect.top + rect.height / 2 : 36;
    const maxRadius = Math.hypot(
      Math.max(cx, window.innerWidth - cx),
      Math.max(cy, window.innerHeight - cy),
    );

    const vt = document.startViewTransition(() => {
      commitTheme();
    });

    vt.ready
      .then(() => {
        document.documentElement.animate(
          {
            clipPath: [
              `circle(0px at ${cx}px ${cy}px)`,
              `circle(${maxRadius}px at ${cx}px ${cy}px)`,
            ],
          },
          {
            duration: 450,
            easing: "cubic-bezier(.65, 0, .35, 1)",
            pseudoElement: "::view-transition-new(root)",
          },
        );
      })
      .catch(() => {});
  }

  // Khởi tạo trạng thái UI cho theme hiện tại
  syncThemeUI(
    (document.documentElement.getAttribute("data-theme") ||
      localStorage.getItem(ADMIN_THEME_KEY) ||
      "light") === "dark"
      ? "dark"
      : "light",
  );

  if (themeToggleBtn) {
    themeToggleBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      const cur =
        document.documentElement.getAttribute("data-theme") === "dark"
          ? "dark"
          : "light";
      applyAdminTheme(cur === "dark" ? "light" : "dark", themeToggleBtn);
    });
  }

  document
    .querySelectorAll(".dropdown-theme-item[data-set-theme]")
    .forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const targetTheme = btn.getAttribute("data-set-theme") || "light";
        const avatarTrigger =
          document.getElementById("topbarAvatarTrigger") || btn;
        applyAdminTheme(targetTheme, avatarTrigger);
      });
    });

  // Phím tắt 'T' chuyển đổi giao diện Sáng / Tối (giống Ignara)
  document.addEventListener("keydown", (e) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    const tag = (
      e.target && e.target.tagName ? e.target.tagName : ""
    ).toLowerCase();
    if (
      tag === "input" ||
      tag === "textarea" ||
      tag === "select" ||
      (e.target && e.target.isContentEditable)
    ) {
      return;
    }
    if (e.key === "t" || e.key === "T") {
      e.preventDefault();
      const cur =
        document.documentElement.getAttribute("data-theme") === "dark"
          ? "dark"
          : "light";
      applyAdminTheme(cur === "dark" ? "light" : "dark", themeToggleBtn);
    }
  });

  // Floating Tooltip (.ignara-tip) khi di chuột vào nút có [data-tip]
  function renderTipContent(tipEl, rawText) {
    const parts = String(rawText || "").split("  ");
    tipEl.innerHTML = "";
    const mainSpan = document.createElement("span");
    mainSpan.textContent = parts[0] || "";
    tipEl.appendChild(mainSpan);
    if (parts[1]) {
      const kbd = document.createElement("kbd");
      kbd.textContent = parts[1];
      tipEl.appendChild(kbd);
    }
  }

  function showIgnaraTip(anchor) {
    hideIgnaraTip();
    const text = anchor.getAttribute("data-tip");
    if (!text) return;
    const tip = document.createElement("div");
    tip.className = "ignara-tip";
    tip._anchor = anchor;
    renderTipContent(tip, text);
    document.body.appendChild(tip);
    const r = anchor.getBoundingClientRect();
    const tr = tip.getBoundingClientRect();
    const left = Math.max(
      8,
      Math.min(
        window.innerWidth - tr.width - 8,
        r.left + r.width / 2 - tr.width / 2,
      ),
    );
    const top = r.bottom + 8;
    tip.style.left = `${left}px`;
    tip.style.top = `${top}px`;
    activeTipEl = tip;
  }

  function hideIgnaraTip() {
    if (activeTipEl) {
      activeTipEl.remove();
      activeTipEl = null;
    }
  }

  document.querySelectorAll("[data-tip]").forEach((el) => {
    el.addEventListener("mouseenter", () => showIgnaraTip(el));
    el.addEventListener("mouseleave", hideIgnaraTip);
    el.addEventListener("focus", () => showIgnaraTip(el));
    el.addEventListener("blur", hideIgnaraTip);
  });

  // Liquid sliding sidebar pill (.admin-nav-pill)
  const adminNav = document.querySelector(".admin-nav");
  let navPillEl = null;
  if (adminNav) {
    navPillEl = document.createElement("div");
    navPillEl.className = "admin-nav-pill";
    adminNav.prepend(navPillEl);
    adminNav.classList.add("has-pill");
  }

  function updateSidebarPill() {
    if (!adminNav || !navPillEl) return;
    const activeItem = adminNav.querySelector(".admin-nav-item.is-active");
    if (!activeItem) {
      navPillEl.style.opacity = "0";
      return;
    }
    const y = activeItem.offsetTop;
    const h = activeItem.offsetHeight;
    navPillEl.style.opacity = "1";
    navPillEl.style.height = `${h}px`;
    navPillEl.style.transform = `translateY(${y}px)`;
  }

  window.addEventListener("resize", updateSidebarPill);

  // Horizontal sliding pill (.pill-slider-thumb) cho 'Theo tháng / Theo quý / Theo năm'
  function syncSegmentedPillSlider(container, immediate = false) {
    if (!container) return;
    let thumb = container.querySelector(":scope > .pill-slider-thumb");
    if (!thumb) {
      thumb = document.createElement("span");
      thumb.className = "pill-slider-thumb";
      thumb.setAttribute("aria-hidden", "true");
      container.prepend(thumb);
      container.classList.add("has-pill-slider");
    }
    const activeBtn = container.querySelector(
      ".pill-seg-btn.active, .analytics-tab-btn.active",
    );
    if (!activeBtn || activeBtn.offsetWidth === 0) return;

    const x = activeBtn.offsetLeft;
    const w = activeBtn.offsetWidth;
    const firstSnap = immediate || !container.classList.contains("pill-ready");

    if (firstSnap) {
      thumb.style.transition = "none";
      thumb.style.width = `${w}px`;
      thumb.style.transform = `translate3d(${x}px, 0, 0)`;
      container.classList.add("pill-ready");
      void thumb.offsetWidth;
      thumb.style.transition = "";
    } else {
      thumb.style.width = `${w}px`;
      thumb.style.transform = `translate3d(${x}px, 0, 0)`;
    }
  }

  function syncAllSegmentedPillSliders(immediate = false) {
    document
      .querySelectorAll(".pill-filter, .analytics-filter-tabs")
      .forEach((el) => {
        syncSegmentedPillSlider(el, immediate);
      });
  }

  function triggerFilterGroupAnim(groupEl) {
    if (!groupEl) return;
    groupEl.classList.remove("is-switching");
    void groupEl.offsetWidth;
    groupEl.classList.add("is-switching");
  }

  document
    .querySelectorAll(".pill-filter, .analytics-filter-tabs")
    .forEach((el) => {
      syncSegmentedPillSlider(el, true);
      if (typeof ResizeObserver !== "undefined") {
        const ro = new ResizeObserver(() => {
          const wasReady = el.classList.contains("pill-ready");
          syncSegmentedPillSlider(el, !wasReady);
        });
        ro.observe(el);
      }
    });
  window.addEventListener("resize", () => syncAllSegmentedPillSliders(true));
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready
      .then(() => syncAllSegmentedPillSliders(true))
      .catch(() => {});
  }

  // Hiệu ứng tách từ (split-word reveal) cho tiêu đề Topbar
  function animateTopbarTitle(text) {
    const tt = document.getElementById("topbarTitle");
    if (!tt) return;
    const words = String(text || "")
      .trim()
      .split(/\s+/);
    tt.innerHTML = words
      .map(
        (w, idx) =>
          `<span class="ignara-word" style="animation-delay:${idx * 38}ms">${w}</span>`,
      )
      .join(" ");
  }

  // Tự động gắn animation stagger mượt cho các dòng bảng (.admin-row) khi danh sách cập nhật
  const listObserver = new MutationObserver((mutations) => {
    mutations.forEach((m) => {
      if (m.type === "childList" && m.addedNodes.length > 0) {
        const container = m.target;
        if (
          container &&
          container.classList &&
          container.classList.contains("admin-list")
        ) {
          const rows = container.querySelectorAll(
            ".admin-row:not(.header-row)",
          );
          rows.forEach((row, idx) => {
            if (idx < 25) {
              row.style.animationDelay = `${idx * 18}ms`;
            }
          });
        }
      }
    });
  });

  document.querySelectorAll(".admin-list").forEach((listEl) => {
    listObserver.observe(listEl, { childList: true });
  });

  // ---------- TIỆN ÍCH API & TOAST ----------
  async function api(path, { method = "GET", body } = {}) {
    const headers = {
      "Content-Type": "application/json",
      "Cache-Control": "no-cache",
    };
    if (session?.token) {
      headers["Authorization"] = "Bearer " + session.token;
    }
    const res = await fetch("/api/admin" + path, {
      method,
      headers,
      cache: "no-store",
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (res.status === 401) {
        logoutNow();
        return;
      }
      if (res.status === 403) {
        if (data.isLocked || data.code === "ACCOUNT_LOCKED") {
          showAdminAccountInvalidModal();
          return;
        }
        // Re-check live access; redirects to login if the role was revoked or the account locked.
        const stillAllowed = await refreshSession();
        if (!stillAllowed) return;
      }
      const err = new Error(data.error || "Có lỗi xảy ra trên máy chủ.");
      err.code = data.code;
      throw err;
    }
    return data;
  }

  const recentToasts = new Map();
  function toast(message, type = "success") {
    const box = document.getElementById("adminToasts");
    if (!box) return;
    const key = `${type}|${String(message || "")}`;
    const now = Date.now();
    const lastShown = recentToasts.get(key) || 0;
    if (now - lastShown < 3500) return;
    recentToasts.set(key, now);
    if (recentToasts.size > 40) {
      for (const [k, ts] of recentToasts.entries()) {
        if (now - ts >= 3500) recentToasts.delete(k);
      }
    }
    const el = document.createElement("div");
    el.className = `admin-toast ${type}`;
    el.textContent = message;
    box.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transition = "opacity 0.3s ease";
      setTimeout(() => el.remove(), 300);
    }, 3600);
  }

  // 1. Tạo dạng cho đơn vị tiền tệ format auto có dấu chấm với chữ đ phía sau. Ví dụ: 10.000.000 đ
  const formatMoney = (n) => {
    const num = Math.round(Number(n || 0));
    const parts = num.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
    return `${parts} đ`;
  };

  // 7. Form chuẩn dd/mm/yyyy
  const formatDate = (d) => {
    if (!d) return "--";
    try {
      const dt = new Date(d);
      if (isNaN(dt.getTime())) return String(d);
      const day = String(dt.getDate()).padStart(2, "0");
      const month = String(dt.getMonth() + 1).padStart(2, "0");
      const year = dt.getFullYear();
      return `${day}/${month}/${year}`;
    } catch {
      return String(d);
    }
  };

  const formatDateTime = (d) => {
    if (!d) return "--";
    try {
      const dt = new Date(d);
      if (isNaN(dt.getTime())) return String(d);
      const day = String(dt.getDate()).padStart(2, "0");
      const month = String(dt.getMonth() + 1).padStart(2, "0");
      const year = dt.getFullYear();
      const hours = String(dt.getHours()).padStart(2, "0");
      const mins = String(dt.getMinutes()).padStart(2, "0");
      const secs = String(dt.getSeconds()).padStart(2, "0");
      return `${hours}:${mins}:${secs} ${day}/${month}/${year}`;
    } catch {
      return String(d);
    }
  };

  // Helper hiển thị thời gian có giờ:phút:giây và nhận diện đơn/hóa đơn trong ngày hôm nay
  const formatTableDateTime = (d) => {
    if (!d) return "--";
    try {
      const dt = new Date(d);
      if (isNaN(dt.getTime())) return String(d);
      const now = new Date();
      const isToday =
        dt.getDate() === now.getDate() &&
        dt.getMonth() === now.getMonth() &&
        dt.getFullYear() === now.getFullYear();
      const day = String(dt.getDate()).padStart(2, "0");
      const month = String(dt.getMonth() + 1).padStart(2, "0");
      const year = dt.getFullYear();
      const hours = String(dt.getHours()).padStart(2, "0");
      const mins = String(dt.getMinutes()).padStart(2, "0");
      const secs = String(dt.getSeconds()).padStart(2, "0");

      const timeStr = `${hours}:${mins}:${secs}`;
      const dateStr = `${day}/${month}/${year}`;

      if (isToday) {
        return `<span style="display:inline-flex; align-items:center; gap:4px; font-weight:800; color:#047857; font-size:12px;"><span style="background:#ecfdf5; color:#065f46; font-size:10px; font-weight:800; padding:1px 5px; border-radius:3px; border:1px solid #a7f3d0;">Hôm nay</span>${timeStr}</span><br><small style="color:#64748b; font-size:11px;">${dateStr}</small>`;
      }
      return `<span style="color:#1e293b; font-weight:700; font-size:12px;">${timeStr}</span><br><small style="color:#64748b; font-size:11px;">${dateStr}</small>`;
    } catch {
      return String(d);
    }
  };

  // 5. Thống nhất lại màu của các trạng thái
  function renderStatusBadge(statusText) {
    const s = String(statusText || "").trim();
    const sl = s.toLowerCase();

    let cls = "badge-success";
    if (
      sl.includes("hủy") ||
      sl.includes("khóa") ||
      sl.includes("ngừng") ||
      sl.includes("hết hạn") ||
      sl.includes("hết hàng")
    ) {
      cls = "badge-danger";
    } else if (
      sl.includes("chờ") ||
      sl.includes("pending") ||
      sl.includes("sắp hết")
    ) {
      cls = "badge-warning";
    } else if (
      sl.includes("xác nhận") ||
      sl.includes("processing") ||
      sl.includes("cần nhập")
    ) {
      cls = "badge-processing";
    } else if (sl.includes("đang giao") || sl.includes("shipped")) {
      cls = "badge-info";
    } else if (sl.includes("hoàn hàng") || sl.includes("returned")) {
      cls = "badge-purple";
    }

    return `<span class="status-badge ${cls}">${s}</span>`;
  }

  // 2. Chỉnh lại toàn bộ bảng lại cho đều
  function buildRowHeader(columns, gridCols = null) {
    const styleAttr = gridCols
      ? `style="grid-template-columns: ${gridCols};"`
      : `style="grid-template-columns: repeat(${columns.length}, minmax(0, 1fr));"`;
    return `
      <div class="admin-row admin-row-header header-row" ${styleAttr}>
        ${columns.map((c) => `<strong>${c}</strong>`).join("")}
      </div>
    `;
  }

  // ---------- STATE TOÀN CỤC ----------
  const state = {
    overview: null,
    accounts: [],
    staff: [],
    customers: [],
    products: [],
    productMap: null,
    invoices: [],
    promotions: [],
    orders: [],
    stock: [],
    categories: [],
    selectedReceiptId: null,
    receiptSortDescending: false,
    suppliers: [],
    selectedSupplierId: null,
    analytics: null,
    reports: null,
  };

  // ---------- PHÂN TRANG DÙNG CHUNG (TỐI ĐA 10 DÒNG/TRANG - TRỪ THỐNG KÊ & BÁO CÁO) ----------
  const paginationState = {};

  function getPaginationAnchor(tableEl) {
    const wrap =
      tableEl.closest(".admin-table-wrap, .promo-table-scroll") || tableEl;
    const parent = wrap.parentElement;
    if (parent && parent.classList.contains("split-layout")) {
      let col = wrap.closest(".admin-table-col");
      if (!col) {
        col = document.createElement("div");
        col.className = "admin-table-col";
        parent.insertBefore(col, wrap);
        col.appendChild(wrap);
      }
    }
    return wrap;
  }

  function removePaginationBar(tableId) {
    const bar = document.getElementById(`${tableId}-pagination`);
    if (bar) bar.remove();
  }

  function buildPageNumbers(current, total) {
    if (total <= 7) {
      return Array.from({ length: total }, (_, i) => i + 1);
    }
    const pages = [1];
    const start = Math.max(2, current - 1);
    const end = Math.min(total - 1, current + 1);
    if (start > 2) pages.push("...");
    for (let p = start; p <= end; p++) pages.push(p);
    if (end < total - 1) pages.push("...");
    pages.push(total);
    return pages;
  }

  function paginateList(tableId, rows, unitLabel, rerenderFn, filterKey = "") {
    const tableEl = document.getElementById(tableId);
    const total = Array.isArray(rows) ? rows.length : 0;
    if (!tableEl || total === 0) {
      removePaginationBar(tableId);
      return [];
    }

    if (!paginationState[tableId]) {
      paginationState[tableId] = {
        page: 1,
        pageSize: 10,
        filterKey: String(filterKey),
      };
    }
    const st = paginationState[tableId];
    const normFilter = String(filterKey);
    if (st.filterKey !== normFilter) {
      st.filterKey = normFilter;
      st.page = 1;
    }

    const pageSize = Math.min(10, Math.max(1, Number(st.pageSize) || 10));
    st.pageSize = pageSize;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    if (st.page > totalPages) st.page = totalPages;
    if (st.page < 1) st.page = 1;

    const startIdx = (st.page - 1) * pageSize;
    const endIdx = Math.min(startIdx + pageSize, total);
    const pageRows = rows.slice(startIdx, endIdx);

    const anchor = getPaginationAnchor(tableEl);
    let bar = document.getElementById(`${tableId}-pagination`);
    if (!bar) {
      bar = document.createElement("div");
      bar.id = `${tableId}-pagination`;
      bar.className = "admin-pagination-bar";
      anchor.insertAdjacentElement("afterend", bar);
    } else if (bar.previousElementSibling !== anchor) {
      anchor.insertAdjacentElement("afterend", bar);
    }

    const pageItems = buildPageNumbers(st.page, totalPages);
    bar.innerHTML = `
      <div class="admin-pagination-info">
        Hiển thị ${startIdx + 1}–${endIdx} / ${total} ${unitLabel}
      </div>
      <div class="admin-pagination-controls">
        <label class="admin-page-size-label">
          <span>Số dòng/trang</span>
          <select class="admin-page-size-select" aria-label="Số dòng mỗi trang">
            <option value="5" ${pageSize === 5 ? "selected" : ""}>5</option>
            <option value="10" ${pageSize === 10 ? "selected" : ""}>10</option>
          </select>
        </label>
        <div class="admin-page-btns">
          <button type="button" class="admin-page-btn is-nav" data-page="prev" ${st.page <= 1 ? "disabled" : ""} aria-label="Trang trước">‹</button>
          ${pageItems
            .map((p) =>
              p === "..."
                ? `<span class="admin-page-ellipsis">…</span>`
                : `<button type="button" class="admin-page-btn ${p === st.page ? "is-active" : ""}" data-page="${p}">${p}</button>`,
            )
            .join("")}
          <button type="button" class="admin-page-btn is-nav" data-page="next" ${st.page >= totalPages ? "disabled" : ""} aria-label="Trang sau">›</button>
        </div>
      </div>
    `;

    bar
      .querySelector(".admin-page-size-select")
      ?.addEventListener("change", (e) => {
        st.pageSize = Math.min(10, Math.max(1, Number(e.target.value) || 10));
        st.page = 1;
        rerenderFn();
      });

    bar.querySelectorAll(".admin-page-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (btn.disabled) return;
        const target = btn.getAttribute("data-page");
        if (target === "prev") {
          if (st.page > 1) st.page -= 1;
          else return;
        } else if (target === "next") {
          if (st.page < totalPages) st.page += 1;
          else return;
        } else {
          const num = Number(target);
          if (num >= 1 && num <= totalPages && num !== st.page) st.page = num;
          else return;
        }
        rerenderFn();
      });
    });

    return pageRows;
  }

  // ---------- 0. TỔNG QUAN (OVERVIEW) ----------
  function renderOverviewTables() {
    const data = state.overview || {};

    // Đơn hàng gần đây
    const ordersBox = document.getElementById("overviewOrders");
    if (ordersBox) {
      if (!data.recentOrders || data.recentOrders.length === 0) {
        removePaginationBar("overviewOrders");
        ordersBox.innerHTML =
          '<div class="admin-empty">Chưa có đơn hàng nào</div>';
      } else {
        const grid =
          "minmax(85px, 0.9fr) minmax(130px, 1.4fr) minmax(110px, 1.1fr) minmax(110px, 1.1fr) minmax(95px, 0.9fr)";
        const sortedRecent = (data.recentOrders || []).slice().sort((a, b) => {
          const getPrio = (s) => {
            const str = String(s || "").toLowerCase();
            if (str.includes("chờ") || str === "pending") return 1;
            if (str.includes("xác nhận") || str === "processing") return 2;
            if (str.includes("giao") || str === "shipped") return 3;
            if (str.includes("thành công") || str === "delivered") return 4;
            return 5;
          };
          const diff = getPrio(a.status) - getPrio(b.status);
          if (diff !== 0) return diff;
          return new Date(b.date || 0) - new Date(a.date || 0);
        });
        const pageOrders = paginateList(
          "overviewOrders",
          sortedRecent,
          "đơn hàng",
          renderOverviewTables,
        );
        ordersBox.innerHTML =
          buildRowHeader(
            ["Mã đơn", "Khách hàng", "Tổng tiền", "Trạng thái", "Ngày tạo"],
            grid,
          ) +
          pageOrders
            .map(
              (o) => `
            <div class="admin-row" style="grid-template-columns: ${grid};">
              <strong>${o.code}</strong>
              <span>${o.customer}</span>
              <span style="color:var(--admin-green); font-weight:600;">${formatMoney(o.total)}</span>
              <span>${renderStatusBadge(o.status)}</span>
              <div style="line-height:1.3;">${formatTableDateTime(o.date)}</div>
            </div>
          `,
            )
            .join("");
      }
    }

    // Hóa đơn gần đây
    const invBox = document.getElementById("overviewInvoices");
    if (invBox) {
      const invList = data.recentInvoices || [];
      if (invList.length === 0) {
        removePaginationBar("overviewInvoices");
        invBox.innerHTML = '<div class="admin-empty">Chưa có hóa đơn</div>';
      } else {
        const pageInvs = paginateList(
          "overviewInvoices",
          invList,
          "hóa đơn",
          renderOverviewTables,
        );
        invBox.innerHTML = pageInvs
          .map(
            (i) => `
          <div class="mini-row">
            <div>
              <strong>${i.code}</strong> - ${i.customer}
              <div style="font-size:10px; color:#888;">${formatDate(i.date)}</div>
            </div>
            <strong style="color:var(--admin-green);">${formatMoney(i.total)}</strong>
          </div>
        `,
          )
          .join("");
      }
    }

    // Phiếu nhập gần đây
    const stockBox = document.getElementById("overviewStock");
    if (stockBox) {
      const rcpList = data.recentReceipts || [];
      if (rcpList.length === 0) {
        removePaginationBar("overviewStock");
        stockBox.innerHTML =
          '<div class="admin-empty">Chưa có phiếu nhập</div>';
      } else {
        const grid =
          "minmax(90px, 1fr) minmax(140px, 1.5fr) minmax(100px, 1fr)";
        const pageRcps = paginateList(
          "overviewStock",
          rcpList,
          "phiếu nhập",
          renderOverviewTables,
        );
        stockBox.innerHTML =
          buildRowHeader(["Mã phiếu", "Nhà cung cấp", "Tổng tiền"], grid) +
          pageRcps
            .map(
              (r) => `
            <div class="admin-row" style="grid-template-columns: ${grid};">
              <strong>${r.code}</strong>
              <span>${r.supplier}</span>
              <span style="font-weight:600; color:var(--admin-gold);">${formatMoney(r.total)}</span>
            </div>
          `,
            )
            .join("");
      }
    }
  }

  async function loadOverview() {
    try {
      const data = await api("/overview");
      state.overview = data;

      // Cập nhật KPIs (banner chỉ có ở Tổng quan)
      const kpis = data.kpis || {};
      const elRev = document.getElementById("kpiRevenue");
      const elOrders = document.getElementById("kpiOrders");
      const elCustomers = document.getElementById("kpiCustomers");
      const elStock = document.getElementById("kpiStock");
      if (elRev) elRev.textContent = formatMoney(kpis.totalRevenue);
      if (elOrders)
        elOrders.textContent = (kpis.ordersCount || 0).toLocaleString("vi-VN");
      if (elCustomers)
        elCustomers.textContent = (kpis.customersCount || 0).toLocaleString(
          "vi-VN",
        );
      if (elStock)
        elStock.textContent =
          (kpis.totalStock || 0).toLocaleString("vi-VN") + " sp";

      renderOverviewTables();

      // Tải danh sách sản phẩm lên overview
      loadProducts(true);
    } catch (err) {
      console.error("Lỗi tải tổng quan:", err);
    }
  }

  // ---------- 1. QUẢN LÝ TÀI KHOẢN VÀ VAI TRÒ ----------
  let selectedAccountId = null;

  window.closeAccountDetail = () => {
    selectedAccountId = null;
    const panel = document.getElementById("accountDetailPanel");
    const layout = document.getElementById("accountSplitLayout");
    if (panel) {
      panel.hidden = true;
      panel.innerHTML = "";
    }
    if (layout) layout.classList.add("no-detail");
    document
      .querySelectorAll("#accountsTable .admin-row.selected-row")
      .forEach((r) => r.classList.remove("selected-row"));
  };

  async function loadAccounts(keyword = "") {
    try {
      const data = await api("/accounts");
      state.accounts = data;
      renderAccountsTable(keyword);
      if (selectedAccountId) {
        const stillExists = state.accounts.some(
          (a) => String(a.id) === String(selectedAccountId),
        );
        if (!stillExists) window.closeAccountDetail();
      }
    } catch (err) {
      toast("Lỗi tải tài khoản: " + err.message, "error");
    }
  }

  function renderAccountsTable(keyword = "") {
    const table = document.getElementById("accountsTable");
    if (!table) return;
    const filter = String(keyword || "").toLowerCase();
    const statusFilter =
      document.getElementById("accountStatusFilter")?.value || "all";
    const rows = state.accounts.filter((a) => {
      if (!a || !a.id || !a.email) return false;
      const isAct = Boolean(
        a.isActive || a.status === "Hoạt động" || a.status === "Đang hoạt động",
      );
      if (statusFilter === "active" && !isAct) return false;
      if (statusFilter === "locked" && isAct) return false;
      return (
        (a.name && a.name.toLowerCase().includes(filter)) ||
        a.email.toLowerCase().includes(filter) ||
        (a.phone && a.phone.toLowerCase().includes(filter))
      );
    });

    // Sắp xếp: tài khoản mới (ID lớn) lên trên, sau trạng thái Hoạt động
    rows.sort((a, b) => {
      const isActA = Boolean(
        a.isActive || a.status === "Hoạt động" || a.status === "Đang hoạt động",
      );
      const isActB = Boolean(
        b.isActive || b.status === "Hoạt động" || b.status === "Đang hoạt động",
      );
      if (isActA !== isActB) return isActA ? -1 : 1;
      // Mới hơn = ID lớn hơn, sắp xếp giảm dần
      if (a.id !== b.id) return Number(b.id) - Number(a.id);
      return String(a.name || "").localeCompare(String(b.name || ""));
    });

    if (rows.length === 0) {
      removePaginationBar("accountsTable");
      table.innerHTML =
        '<div class="admin-empty">Không tìm thấy tài khoản nào</div>';
      return;
    }

    const pageRows = paginateList(
      "accountsTable",
      rows,
      "tài khoản",
      () =>
        renderAccountsTable(
          document.getElementById("accountSearch")?.value || "",
        ),
      filter,
    );

    const grid =
      "minmax(0, 1.65fr) minmax(0, 0.95fr) minmax(0, 1fr) minmax(0, 0.95fr) minmax(0, 0.95fr)";
    table.innerHTML =
      buildRowHeader(
        [
          "Họ tên & Email",
          "Số điện thoại",
          "Vai trò",
          "Trạng thái",
          "Thao tác",
        ],
        grid,
      ) +
      pageRows
        .map(
          (item) => `
        <div class="admin-row ${String(selectedAccountId) === String(item.id) ? "selected-row" : ""}" id="account-row-${item.id}" style="grid-template-columns: ${grid};">
          <div>
            <strong>${item.name}</strong>
            <small style="display:block; color:#777;">${item.email}</small>
          </div>
          <span>${item.phone || "--"}</span>
          <span>
            ${(item.roles || [])
              .map((r) => {
                const isAdm = r === "ADMIN" || r === "Quản trị viên";
                const isWh = r === "WAREHOUSE_STAFF" || r === "Nhân viên kho";
                const isStf = r === "SALES_STAFF" || r === "Nhân viên";
                const cls = isAdm
                  ? "tag-admin"
                  : isWh || isStf
                    ? "tag-staff"
                    : "tag-customer";
                const lbl = isAdm
                  ? "Quản trị viên"
                  : isWh
                    ? "Nhân viên kho"
                    : isStf
                      ? "Nhân viên"
                      : "Khách hàng";
                return `<span class="table-tag ${cls}">${lbl}</span>`;
              })
              .join(" ")}
          </span>
          <span>
            ${renderStatusBadge(item.status)}
          </span>
          <div class="table-actions">
            <button type="button" class="mini-btn" onclick="editAccount('${item.id}')">Sửa</button>
            ${
              item.role === "ADMIN"
                ? ""
                : `
            <button type="button" class="mini-btn ${item.isActive ? "danger" : "success"}" style="${!item.isActive ? "background:#059669; color:#fff; border:none;" : ""}" onclick="toggleAccount('${item.id}')">
              ${item.isActive ? "Khóa" : "Mở"}
            </button>`
            }
          </div>
        </div>
      `,
        )
        .join("");
  }

  window.editAccount = (id) => {
    const item = state.accounts.find((a) => String(a.id) === String(id));
    if (!item) return;
    const panel = document.getElementById("accountDetailPanel");
    const layout = document.getElementById("accountSplitLayout");
    if (!panel || !layout) return;

    selectedAccountId = item.id;
    document
      .querySelectorAll("#accountsTable .admin-row.selected-row")
      .forEach((r) => r.classList.remove("selected-row"));
    const activeRow = document.getElementById(`account-row-${item.id}`);
    if (activeRow) activeRow.classList.add("selected-row");

    const esc = (v) =>
      String(v ?? "")
        .replace(/&/g, "&amp;")
        .replace(/"/g, "&quot;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
    const roleVal = item.role || "SALES_STAFF";
    const isCustomer = roleVal === "CUSTOMER";
    const statusVal =
      item.status === "Khóa" || item.isActive === false ? "Khóa" : "Hoạt động";

    panel.hidden = false;
    layout.classList.remove("no-detail");
    panel.innerHTML = `
      <div class="profile-sf-wrap">
        <div class="inv-sf-topbar">
          <div class="inv-sf-topbar-left">
            <h3 class="inv-sf-title">Cập nhật tài khoản</h3>
            ${renderStatusBadge(item.status)}
          </div>
          <button type="button" class="inv-sf-close" onclick="closeAccountDetail()" title="Đóng">&times;</button>
        </div>
        <form id="accountEditSubform">
          <input type="hidden" name="id" value="${esc(item.id)}" />
          <div class="profile-sf-body">
            <label class="profile-sf-field">
              Họ và tên
              <input name="name" type="text" value="${esc(item.name)}" placeholder="Nguyễn Văn A" required />
            </label>
            <label class="profile-sf-field">
              Email
              <input name="email" type="email" value="${esc(item.email)}" placeholder="example@jewels.vn" required />
              <span class="email-exists-error" style="display:none; color:#dc2626; font-size:11.5px; font-weight:500;">Email này đã được sử dụng</span>
            </label>
            <div class="profile-sf-grid-2">
              <label class="profile-sf-field">
                Số điện thoại
                <input name="phone" type="tel" value="${esc(item.phone || "")}" placeholder="0901234567" />
              </label>
              <label class="profile-sf-field">
                Mật khẩu mới
                <input name="password" type="password" placeholder="Để trống nếu không đổi" />
              </label>
            </div>
            <div class="profile-sf-grid-2">
              <label class="profile-sf-field">
                Vai trò hệ thống
                <select name="role" ${isCustomer ? "disabled" : ""}>
                  <option value="CUSTOMER" ${roleVal === "CUSTOMER" ? "selected" : ""} disabled hidden>CUSTOMER (Khách hàng)</option>
                  <option value="SALES_STAFF" ${roleVal === "SALES_STAFF" ? "selected" : ""}>SALES_STAFF (NV bán hàng)</option>
                  <option value="WAREHOUSE_STAFF" ${roleVal === "WAREHOUSE_STAFF" ? "selected" : ""}>WAREHOUSE_STAFF (NV kho)</option>
                  <option value="ADMIN" ${roleVal === "ADMIN" ? "selected" : ""}>ADMIN (Quản trị viên)</option>
                </select>
              </label>
              <label class="profile-sf-field">
                Trạng thái
                <select name="status" ${isCustomer ? "disabled" : ""}>
                  <option value="Hoạt động" ${statusVal === "Hoạt động" ? "selected" : ""}>Hoạt động</option>
                  <option value="Khóa" ${statusVal === "Khóa" ? "selected" : ""}>Khóa tài khoản</option>
                </select>
              </label>
            </div>
          </div>
          <div class="profile-sf-footer">
            <button type="button" class="admin-secondary-btn" onclick="closeAccountDetail()">Hủy</button>
            <button type="submit" class="admin-primary-btn">Lưu vào Supabase</button>
          </div>
        </form>
      </div>
    `;

    const subform = document.getElementById("accountEditSubform");
    if (!subform) return;
    const emailInp = subform.querySelector('[name="email"]');
    if (emailInp) {
      emailInp.addEventListener("blur", (e) => {
        const em = e.target.value.trim().toLowerCase();
        const exists =
          Boolean(em) &&
          (state.accounts || []).some(
            (a) =>
              a &&
              String(a.id) !== String(item.id) &&
              String(a.email || "").toLowerCase() === em,
          );
        const errSpan = subform.querySelector(".email-exists-error");
        if (errSpan) errSpan.style.display = exists ? "block" : "none";
      });
    }
    subform.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(subform);
      const body = {
        name: fd.get("name"),
        email: fd.get("email"),
        phone: fd.get("phone"),
        password: fd.get("password"),
      };
      if (!isCustomer) {
        const rVal = fd.get("role");
        const sVal = fd.get("status");
        if (rVal) body.role = rVal;
        if (sVal) body.status = sVal;
      }
      try {
        await api(`/accounts/${item.id}`, { method: "PUT", body });
        if (!isCustomer && body.status !== undefined) {
          broadcast("ACCOUNT_CHANGED", {
            userId: item.id,
            email: body.email || item.email,
            isActive: body.status === "Hoạt động",
            status: body.status,
          });
        }
        toast("Đã cập nhật tài khoản thành công!");
        window.closeAccountDetail();
        loadAccounts(document.getElementById("accountSearch")?.value || "");
        if (permissions.includes("staff")) loadStaff();
        if (permissions.includes("customers")) loadCustomers();
      } catch (err) {
        toast("Lỗi: " + err.message, "error");
      }
    });
  };

  window.toggleAccount = async (id) => {
    try {
      const target = state.accounts.find((a) => a.id === id);
      const res = await api(`/accounts/${id}/toggle`, { method: "PUT" });
      broadcast("ACCOUNT_CHANGED", {
        userId: id,
        email: target?.email,
        isActive: res.isActive,
      });
      toast("Đã cập nhật trạng thái tài khoản!");
      loadAccounts();
      loadCustomers();
    } catch (err) {
      toast("Lỗi: " + err.message, "error");
    }
  };

  // ---------- 2. QUẢN LÝ NHÂN VIÊN ----------
  let selectedStaffId = null;

  window.closeStaffDetail = () => {
    selectedStaffId = null;
    const panel = document.getElementById("staffDetailPanel");
    const layout = document.getElementById("staffSplitLayout");
    if (panel) {
      panel.hidden = true;
      panel.innerHTML = "";
    }
    if (layout) layout.classList.add("no-detail");
    document
      .querySelectorAll("#staffTable .admin-row.selected-row")
      .forEach((r) => r.classList.remove("selected-row"));
  };

  async function loadStaff(keyword = "") {
    try {
      const data = await api("/staff");
      state.staff = data;
      renderStaffTable(keyword);
      if (selectedStaffId) {
        const stillExists = state.staff.some(
          (s) => String(s.id) === String(selectedStaffId),
        );
        if (!stillExists) window.closeStaffDetail();
      }
    } catch (err) {
      toast("Lỗi tải nhân viên: " + err.message, "error");
    }
  }

  function renderStaffTable(keyword = "") {
    const table = document.getElementById("staffTable");
    if (!table) return;
    const filter = String(keyword || "").toLowerCase();
    const statusFilter =
      document.getElementById("staffStatusFilter")?.value || "all";
    const rows = state.staff.filter((s) => {
      if (!s || !s.id || !s.email) return false;
      const isAct = Boolean(
        s.isActive || s.status === "Làm việc" || s.status === "Đang làm việc",
      );
      if (statusFilter === "active" && !isAct) return false;
      if (statusFilter === "locked" && isAct) return false;
      return (
        (s.name && s.name.toLowerCase().includes(filter)) ||
        s.email.toLowerCase().includes(filter) ||
        (s.position && s.position.toLowerCase().includes(filter))
      );
    });

    // Sắp xếp trạng thái hiện hữu (Đang làm việc / Làm việc) xếp từ trên xuống dưới
    rows.sort((a, b) => {
      const isActA = Boolean(
        a.isActive || a.status === "Làm việc" || a.status === "Đang làm việc",
      );
      const isActB = Boolean(
        b.isActive || b.status === "Làm việc" || b.status === "Đang làm việc",
      );
      if (isActA !== isActB) return isActA ? -1 : 1;
      return String(a.name || "").localeCompare(String(b.name || ""));
    });

    if (rows.length === 0) {
      removePaginationBar("staffTable");
      table.innerHTML =
        '<div class="admin-empty">Không tìm thấy nhân viên nào</div>';
      return;
    }

    const pageRows = paginateList(
      "staffTable",
      rows,
      "nhân viên",
      () =>
        renderStaffTable(document.getElementById("staffSearch")?.value || ""),
      filter,
    );

    const grid =
      "minmax(0, 1.45fr) minmax(0, 0.95fr) minmax(0, 1.05fr) minmax(0, 1.15fr) minmax(0, 0.95fr) minmax(0, 0.7fr)";
    table.innerHTML =
      buildRowHeader(
        [
          "Nhân viên",
          "Số điện thoại",
          "Chức vụ",
          "Địa chỉ",
          "Trạng thái",
          "Thao tác",
        ],
        grid,
      ) +
      pageRows
        .map(
          (item) => `
        <div class="admin-row ${String(selectedStaffId) === String(item.id) ? "selected-row" : ""}" id="staff-row-${item.id}" style="grid-template-columns: ${grid};">
          <div>
            <strong>${item.name}</strong>
            <small style="display:block; color:#777;">${item.email}</small>
          </div>
          <span>${item.phone || "--"}</span>
          <span><span class="table-tag tag-staff">${item.position}</span></span>
          <small>${item.address || "--"}</small>
          <span>${renderStatusBadge(item.status)}</span>
          <div class="table-actions">
            <button type="button" class="mini-btn" onclick="editStaff('${item.id}')">Sửa</button>
            ${scopes.staffSelfOnly || (session.roles && session.roles[0] === "ADMIN") ? "" : `<button type="button" class="mini-btn danger" onclick="deleteStaff('${item.id}')">Xóa</button>`}
          </div>
        </div>
      `,
        )
        .join("");
  }

  window.editStaff = (id) => {
    const item = state.staff.find((s) => String(s.id) === String(id));
    if (!item) return;
    const panel = document.getElementById("staffDetailPanel");
    const layout = document.getElementById("staffSplitLayout");
    if (!panel || !layout) return;

    selectedStaffId = item.id;
    document
      .querySelectorAll("#staffTable .admin-row.selected-row")
      .forEach((r) => r.classList.remove("selected-row"));
    const activeRow = document.getElementById(`staff-row-${item.id}`);
    if (activeRow) activeRow.classList.add("selected-row");

    const esc = (v) =>
      String(v ?? "")
        .replace(/&/g, "&amp;")
        .replace(/"/g, "&quot;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
    const selfOnly = Boolean(scopes.staffSelfOnly);
    const pos = item.position || "Nhân viên bán hàng";
    const statusVal =
      item.status === "Nghỉ việc" || item.isActive === false
        ? "Nghỉ việc"
        : "Làm việc";

    panel.hidden = false;
    layout.classList.remove("no-detail");
    panel.innerHTML = `
      <div class="profile-sf-wrap">
        <div class="inv-sf-topbar">
          <div class="inv-sf-topbar-left">
            <h3 class="inv-sf-title">Cập nhật hồ sơ nhân viên</h3>
            ${renderStatusBadge(item.status)}
          </div>
          <button type="button" class="inv-sf-close" onclick="closeStaffDetail()" title="Đóng" aria-label="Đóng hồ sơ nhân viên">&times;</button>
        </div>
        <form id="staffEditSubform">
          <input type="hidden" name="id" value="${esc(item.id)}" />
          <div class="profile-sf-body">
            <label class="profile-sf-field">
              Họ và tên
              <input name="name" type="text" value="${esc(item.name)}" placeholder="Trần Thị B" required />
            </label>
            <label class="profile-sf-field">
              Email
              <input name="email" type="email" value="${esc(item.email)}" placeholder="nhanvien@jewels.vn" ${selfOnly ? "disabled" : "required"} />
              <span class="email-exists-error" style="display:none; color:#dc2626; font-size:11.5px; font-weight:500;">Email này đã được sử dụng</span>
            </label>
            <div class="profile-sf-grid-2">
              <label class="profile-sf-field">
                Số điện thoại
                <input name="phone" type="tel" value="${esc(item.phone || "")}" placeholder="0912345678" />
              </label>
              <label class="profile-sf-field">
                Trạng thái
                <select name="status" ${selfOnly ? "disabled" : ""}>
                  <option value="Làm việc" ${statusVal === "Làm việc" ? "selected" : ""}>Đang làm việc</option>
                  <option value="Nghỉ việc" ${statusVal === "Nghỉ việc" ? "selected" : ""}>Nghỉ việc</option>
                </select>
              </label>
            </div>
            <label class="profile-sf-field">
              Chức vụ
              <select name="position" ${selfOnly ? "disabled" : ""}>
                <option value="Nhân viên bán hàng" ${pos === "Nhân viên bán hàng" ? "selected" : ""}>Nhân viên bán hàng</option>
                <option value="Quản lý chi nhánh" ${pos === "Quản lý chi nhánh" ? "selected" : ""}>Quản lý chi nhánh</option>
                <option value="Nhân viên kho" ${pos === "Nhân viên kho" ? "selected" : ""}>Nhân viên kho</option>
                <option value="Quản trị viên" ${pos === "Quản trị viên" ? "selected" : ""}>Quản trị viên</option>
              </select>
            </label>
            <label class="profile-sf-field">
              Địa chỉ làm việc
              <input name="address" type="text" value="${esc(item.address || "")}" placeholder="Trụ sở Jewels - Q.1, TP.HCM" />
            </label>
          </div>
          <div class="profile-sf-footer">
            <button type="button" class="admin-secondary-btn" onclick="closeStaffDetail()">Hủy</button>
            <button type="submit" class="admin-primary-btn">Lưu nhân viên</button>
          </div>
        </form>
      </div>
    `;

    const subform = document.getElementById("staffEditSubform");
    if (!subform) return;
    const emailInp = subform.querySelector('[name="email"]');
    if (emailInp && !selfOnly) {
      emailInp.addEventListener("blur", (e) => {
        const em = e.target.value.trim().toLowerCase();
        const exists =
          Boolean(em) &&
          (state.staff || []).some(
            (s) =>
              s &&
              String(s.id) !== String(item.id) &&
              String(s.email || "").toLowerCase() === em,
          );
        const errSpan = subform.querySelector(".email-exists-error");
        if (errSpan) errSpan.style.display = exists ? "block" : "none";
      });
    }
    subform.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(subform);
      const body = {
        name: fd.get("name"),
        phone: fd.get("phone"),
        address: fd.get("address"),
      };
      if (!selfOnly) {
        body.email = fd.get("email");
        const pVal = fd.get("position");
        const sVal = fd.get("status");
        if (pVal) body.position = pVal;
        if (sVal) body.status = sVal;
      }
      try {
        await api(`/staff/${item.id}`, { method: "PUT", body });
        const effectiveActive =
          !selfOnly && body.status !== undefined
            ? body.status === "Làm việc"
            : Boolean(item.isActive !== false);
        broadcast(
          !selfOnly && body.status !== undefined
            ? "ACCOUNT_CHANGED"
            : "STAFF_CHANGED",
          {
            userId: item.id,
            email: body.email || item.email,
            isActive: effectiveActive,
            status: (!selfOnly && body.status) || item.status || "Làm việc",
            action: "profile_update",
          },
        );
        toast("Đã cập nhật nhân viên!");
        window.closeStaffDetail();
        loadStaff(document.getElementById("staffSearch")?.value || "");
        if (selfOnly) refreshSession();
      } catch (err) {
        toast("Lỗi: " + err.message, "error");
      }
    });
  };

  window.deleteStaff = async (id) => {
    if (!confirm("Bạn có chắc muốn xóa nhân viên này khỏi danh sách?")) return;
    try {
      await api(`/staff/${id}`, { method: "DELETE" });
      toast("Đã xóa nhân viên!");
      loadStaff();
      loadAccounts();
    } catch (err) {
      toast("Lỗi: " + err.message, "error");
    }
  };

  // ---------- 3. QUẢN LÝ KHÁCH HÀNG ----------
  let selectedCustomerId = null;

  window.closeCustomerDetail = () => {
    selectedCustomerId = null;
    const panel = document.getElementById("customerDetailPanel");
    const layout = document.getElementById("customerSplitLayout");
    if (panel) {
      panel.hidden = true;
      panel.innerHTML = "";
    }
    if (layout) layout.classList.add("no-detail");
    document
      .querySelectorAll("#customersTable .admin-row.selected-row")
      .forEach((r) => r.classList.remove("selected-row"));
  };

  async function loadCustomers(keyword = "") {
    try {
      const data = await api("/customers");
      state.customers = data;
      renderCustomersTable(keyword);
      if (selectedCustomerId) {
        const stillExists = state.customers.some(
          (c) => String(c.id) === String(selectedCustomerId),
        );
        if (!stillExists) window.closeCustomerDetail();
      }
    } catch (err) {
      toast("Lỗi tải khách hàng: " + err.message, "error");
    }
  }

  function renderCustomersTable(keyword = "") {
    const table = document.getElementById("customersTable");
    if (!table) return;
    const canManageCustomerStatus = (session.roles || []).includes("ADMIN");
    const filter = String(keyword || "").toLowerCase();
    const statusFilter =
      document.getElementById("customerStatusFilter")?.value || "all";
    const rows = state.customers.filter((c) => {
      const isAct = Boolean(
        c.isActive || c.status === "Hoạt động" || c.status === "Đang hoạt động",
      );
      if (statusFilter === "active" && !isAct) return false;
      if (statusFilter === "locked" && isAct) return false;
      return (
        c.name.toLowerCase().includes(filter) ||
        c.email.toLowerCase().includes(filter) ||
        c.phone.toLowerCase().includes(filter)
      );
    });

    // Sắp xếp trạng thái hiện hữu (Hoạt động) xếp từ trên xuống dưới
    rows.sort((a, b) => {
      const isActA = Boolean(
        a.isActive || a.status === "Hoạt động" || a.status === "Đang hoạt động",
      );
      const isActB = Boolean(
        b.isActive || b.status === "Hoạt động" || b.status === "Đang hoạt động",
      );
      if (isActA !== isActB) return isActA ? -1 : 1;
      return Number(b.totalSpent || 0) - Number(a.totalSpent || 0);
    });

    if (rows.length === 0) {
      removePaginationBar("customersTable");
      table.innerHTML =
        '<div class="admin-empty">Không tìm thấy khách hàng nào</div>';
      return;
    }

    const pageRows = paginateList(
      "customersTable",
      rows,
      "khách hàng",
      () =>
        renderCustomersTable(
          document.getElementById("customerSearch")?.value || "",
        ),
      filter,
    );

    const grid =
      "minmax(0, 1.55fr) minmax(0, 0.95fr) minmax(0, 1fr) minmax(0, 0.65fr) minmax(0, 0.9fr) minmax(0, 1.05fr)";
    table.innerHTML =
      buildRowHeader(
        [
          "Khách hàng",
          "Số điện thoại",
          "Chi tiêu",
          "Đơn hàng",
          "Trạng thái",
          "Thao tác",
        ],
        grid,
      ) +
      pageRows
        .map(
          (item) => `
        <div class="admin-row ${String(selectedCustomerId) === String(item.id) ? "selected-row" : ""}" id="customer-row-${item.id}" style="grid-template-columns: ${grid};">
          <div>
            <strong>${item.name}</strong>
            <small style="display:block; color:#777;">${item.email}</small>
          </div>
          <span>${item.phone || "--"}</span>
          <strong style="color:var(--admin-green);">${formatMoney(item.totalSpent)}</strong>
          <span>${item.orderCount || 0} đơn</span>
          <span>
            ${renderStatusBadge(item.status)}
          </span>
          <div class="table-actions">
            <button type="button" class="mini-btn" onclick="editCustomer('${item.id}')">Sửa</button>
            ${
              canManageCustomerStatus
                ? `<button type="button" class="mini-btn ${item.isActive ? "danger" : "success"}" style="${!item.isActive ? "background:#059669; color:#fff; border:none;" : ""}" onclick="toggleCustomer('${item.id}')">
              ${item.isActive ? "Khóa" : "Mở"}
            </button>`
                : ""
            }
          </div>
        </div>
      `,
        )
        .join("");
  }

  window.toggleCustomer = async (id) => {
    try {
      const target = state.customers.find((c) => c.id === id);
      const res = await api(`/customers/${id}/toggle`, { method: "PUT" });
      broadcast("ACCOUNT_CHANGED", {
        userId: id,
        email: target?.email,
        isActive: res.isActive,
      });
      toast("Đã cập nhật trạng thái khách hàng!");
      loadCustomers();
      loadAccounts();
    } catch (err) {
      toast("Lỗi: " + err.message, "error");
    }
  };

  window.editCustomer = (id) => {
    const item = state.customers.find((c) => String(c.id) === String(id));
    if (!item) return;
    const panel = document.getElementById("customerDetailPanel");
    const layout = document.getElementById("customerSplitLayout");
    if (!panel || !layout) return;

    selectedCustomerId = item.id;
    document
      .querySelectorAll("#customersTable .admin-row.selected-row")
      .forEach((r) => r.classList.remove("selected-row"));
    const activeRow = document.getElementById(`customer-row-${item.id}`);
    if (activeRow) activeRow.classList.add("selected-row");

    const esc = (v) =>
      String(v ?? "")
        .replace(/&/g, "&amp;")
        .replace(/"/g, "&quot;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
    const maxYear = new Date().getFullYear() - 18;
    let dobVal = item.dob || "";
    const m = String(dobVal).match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m && parseInt(m[1], 10) > maxYear) {
      dobVal = `${maxYear}-${m[2]}-${m[3]}`;
    } else if (m) {
      dobVal = `${m[1]}-${m[2]}-${m[3]}`;
    } else {
      dobVal = "";
    }
    const statusVal =
      item.status === "Khóa" || item.isActive === false ? "Khóa" : "Hoạt động";
    const canManageCustomerStatus = (session.roles || []).includes("ADMIN");

    panel.hidden = false;
    layout.classList.remove("no-detail");
    panel.innerHTML = `
      <div class="profile-sf-wrap">
        <div class="inv-sf-topbar">
          <div class="inv-sf-topbar-left">
            <h3 class="inv-sf-title">Cập nhật hồ sơ khách hàng</h3>
            ${renderStatusBadge(item.status)}
          </div>
          <button type="button" class="inv-sf-close" onclick="closeCustomerDetail()" title="Đóng" aria-label="Đóng hồ sơ khách hàng">&times;</button>
        </div>
        <form id="customerEditSubform">
          <input type="hidden" name="id" value="${esc(item.id)}" />
          <div class="profile-sf-body">
            <label class="profile-sf-field">
              Họ và tên
              <input name="name" type="text" value="${esc(item.name)}" required />
            </label>
            <label class="profile-sf-field">
              Email
              <input name="email" type="email" value="${esc(item.email)}" required />
              <span class="email-exists-error" style="display:none; color:#dc2626; font-size:11.5px; font-weight:500;">Email này đã được sử dụng</span>
            </label>
            <div class="profile-sf-grid-2">
              <label class="profile-sf-field">
                Số điện thoại
                <input name="phone" type="tel" value="${esc(item.phone || "")}" required />
              </label>
              <label class="profile-sf-field">
                Ngày sinh
                <input name="dob" type="date" value="${esc(dobVal)}" min="1900-01-01" max="${maxYear}-12-31" />
              </label>
            </div>
            <div class="profile-sf-grid-2">
              <label class="profile-sf-field">
                Địa chỉ giao hàng
                <input name="address" type="text" value="${esc(item.address || "")}" placeholder="Địa chỉ mặc định" />
              </label>
              <label class="profile-sf-field">
                Trạng thái
                <select name="status" ${canManageCustomerStatus ? "" : "disabled"}>
                  <option value="Hoạt động" ${statusVal === "Hoạt động" ? "selected" : ""}>Hoạt động</option>
                  <option value="Khóa" ${statusVal === "Khóa" ? "selected" : ""}>Khóa tài khoản</option>
                </select>
              </label>
            </div>
          </div>
          <div class="profile-sf-footer">
            <button type="button" class="admin-secondary-btn" onclick="closeCustomerDetail()">Hủy</button>
            <button type="submit" class="admin-primary-btn">Lưu khách hàng</button>
          </div>
        </form>
      </div>
    `;

    const subform = document.getElementById("customerEditSubform");
    if (!subform) return;
    const emailInp = subform.querySelector('[name="email"]');
    if (emailInp) {
      emailInp.addEventListener("blur", (e) => {
        const em = e.target.value.trim().toLowerCase();
        const exists =
          Boolean(em) &&
          (state.customers || []).some(
            (c) =>
              c &&
              String(c.id) !== String(item.id) &&
              String(c.email || "").toLowerCase() === em,
          );
        const errSpan = subform.querySelector(".email-exists-error");
        if (errSpan) errSpan.style.display = exists ? "block" : "none";
      });
    }
    subform.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(subform);
      const rawDob = String(fd.get("dob") || "").trim();
      if (rawDob) {
        const dm = rawDob.match(/^(\d{4})-(\d{2})-(\d{2})/);
        if (
          !dm ||
          parseInt(dm[1], 10) > maxYear ||
          parseInt(dm[1], 10) < 1900
        ) {
          toast(
            `Ngày sinh không hợp lệ: Năm sinh phải từ năm ${maxYear} trở về trước (trên 18 tuổi).`,
            "error",
          );
          return;
        }
      }
      const body = {
        name: fd.get("name"),
        email: fd.get("email"),
        phone: fd.get("phone"),
        dob: rawDob || null,
        address: fd.get("address"),
      };
      if (canManageCustomerStatus) body.status = fd.get("status");
      try {
        await api(`/customers/${item.id}`, { method: "PUT", body });
        if (canManageCustomerStatus) {
          broadcast("ACCOUNT_CHANGED", {
            userId: item.id,
            email: body.email,
            isActive: body.status === "Hoạt động",
          });
        }
        toast("Đã cập nhật khách hàng!");
        window.closeCustomerDetail();
        loadCustomers(document.getElementById("customerSearch")?.value || "");
      } catch (err) {
        toast("Lỗi: " + err.message, "error");
      }
    });
  };

  // ---------- 4. QUẢN LÝ SẢN PHẨM ----------
  function isReceiptDraftProduct(p) {
    if (!p) return false;
    if (p.isReceiptDraft) return true;
    if (p.isActive) return false;
    const vars = p.variants || [];
    return (
      vars.length === 1 &&
      String(vars[0].material || "").trim() === "Chưa phân loại" &&
      !String(p.description || "").trim()
    );
  }

  function renderOverviewProducts() {
    const overviewBox = document.getElementById("overviewProducts");
    if (!overviewBox) return;
    const products = (state.products || []).filter(
      (p) => !isReceiptDraftProduct(p),
    );
    if (products.length === 0) {
      removePaginationBar("overviewProducts");
      overviewBox.innerHTML =
        '<div class="admin-empty">Chưa có sản phẩm nào trong kho</div>';
      return;
    }
    const grid =
      "60px minmax(160px, 2fr) minmax(110px, 1.2fr) minmax(110px, 1.1fr) minmax(95px, 1fr) minmax(120px, 1.2fr) minmax(90px, 0.9fr)";
    const sortedOverviewProducts = products.slice().sort((a, b) => {
      const getPrio = (p) => {
        const s = String(p.status || "").toLowerCase();
        if (s.includes("mở bán") || (p.isActive && p.stock > 0)) return 1;
        if (s.includes("hết hàng") || (p.isActive && p.stock <= 0)) return 2;
        return 3;
      };
      const diff = getPrio(a) - getPrio(b);
      if (diff !== 0) return diff;
      return (b.id || 0) - (a.id || 0);
    });
    const pageProducts = paginateList(
      "overviewProducts",
      sortedOverviewProducts,
      "sản phẩm",
      renderOverviewProducts,
    );
    overviewBox.innerHTML =
      buildRowHeader(
        [
          "Ảnh",
          "Tên sản phẩm",
          "Danh mục",
          "Đơn giá",
          "Số lượng tồn",
          "Tình trạng kho",
          "Thao tác",
        ],
        grid,
      ) +
      pageProducts
        .map((p) => {
          let stockBadge = "";
          if (p.stock <= 0) {
            stockBadge =
              '<span class="status-badge badge-danger">Hết hàng</span>';
          } else if (p.stock <= 5) {
            stockBadge = `<span class="status-badge badge-warning">Sắp hết (${p.stock})</span>`;
          } else if (p.stock <= 15) {
            stockBadge = `<span class="status-badge badge-processing">Cần nhập (${p.stock})</span>`;
          } else {
            stockBadge = `<span class="status-badge badge-success">Đủ hàng (${p.stock})</span>`;
          }
          return `
          <div class="admin-row" style="grid-template-columns: ${grid};">
            <img src="${p.image}" alt="" class="table-thumb">
            <div>
              <strong>${p.name}</strong>
              <small style="display:block; color:#888;">Mã: #PRO-${p.id}</small>
            </div>
            <span>${p.category}</span>
            <strong style="color:var(--admin-gold);">${formatMoney(p.price)}</strong>
            <span style="font-weight:600;">${p.stock} cái</span>
            <span>${stockBadge}</span>
            <div class="table-actions">
              <button type="button" class="mini-btn" onclick="switchTab('stock')">Nhập kho</button>
            </div>
          </div>
        `;
        })
        .join("");
  }

  // ---------- TÌM KIẾM NÂNG CAO: MAP + LỌC AND/OR TRÊN FRONTEND ----------
  function setProducts(products) {
    state.products = products || [];
    const listedProducts = state.products.filter(
      (p) => !isReceiptDraftProduct(p),
    );
    state.productMap = window.JewelsAdvancedSearch.toRecordMap(listedProducts);
    fillProductFilterOptions();
  }

  function fillProductFilterOptions() {
    const allProducts = state.products || [];
    const products = allProducts.filter((p) => !isReceiptDraftProduct(p));
    const collectCats = (list) => {
      const result = [];
      const seen = new Set();
      for (const p of list) {
        if (p.categoryId == null || seen.has(String(p.categoryId))) continue;
        seen.add(String(p.categoryId));
        result.push({
          id: p.categoryId,
          name: p.category || String(p.categoryId),
        });
      }
      result.sort((a, b) => Number(a.id) - Number(b.id));
      return result;
    };
    const cats = collectCats(products);
    const formCats = collectCats(allProducts);

    const catSel = document.getElementById("productFilterCategory");
    if (catSel) {
      const prev = catSel.value;
      catSel.innerHTML =
        '<option value="">Tất cả danh mục</option>' +
        cats.map((c) => `<option value="${c.id}">${c.name}</option>`).join("");
      if (Array.from(catSel.options).some((o) => o.value === prev))
        catSel.value = prev;
    }

    // Select danh mục trong form thêm/sửa dùng chung dữ liệu đã tải (gồm cả sản phẩm mới đã nhập kho).
    const formCatSel = document.getElementById("productCategorySelect");
    if (formCatSel && formCats.length > 0) {
      const prev = formCatSel.value;
      formCatSel.innerHTML = formCats
        .map((c) => `<option value="${c.id}">${c.name}</option>`)
        .join("");
      if (Array.from(formCatSel.options).some((o) => o.value === prev))
        formCatSel.value = prev;
    }

    const matSel = document.getElementById("productFilterMaterial");
    if (matSel) {
      const prev = matSel.value;
      const materials = [
        ...new Set(
          products.flatMap((p) =>
            (p.variants || []).map((v) => v.material).filter(Boolean),
          ),
        ),
      ].sort((a, b) => String(a).localeCompare(String(b), "vi"));
      matSel.innerHTML =
        '<option value="">Tất cả chất liệu</option>' +
        materials.map((m) => `<option value="${m}">${m}</option>`).join("");
      if (Array.from(matSel.options).some((o) => o.value === prev))
        matSel.value = prev;
    }
  }

  function readProductFilters() {
    const val = (id) => document.getElementById(id)?.value ?? "";
    return {
      keyword: val("productSearch"),
      categoryId: val("productFilterCategory"),
      material: val("productFilterMaterial"),
      priceMax: val("productFilterPrice").replace(/\D/g, ""),
      stockStatus: val("productFilterStock"),
      status: val("productFilterStatus"),
    };
  }

  function readProductLogic() {
    const checked = document.querySelector(
      'input[name="productLogic"]:checked',
    );
    return checked?.value === "OR" ? "OR" : "AND";
  }

  // Chưa tải xong dữ liệu thì không cho tìm kiếm (tránh kết quả sai trên Map rỗng/cũ).
  function setProductSearchReady(ready) {
    const form = document.getElementById("productAdvSearch");
    if (!form) return;
    form.querySelectorAll("input, select, button").forEach((el) => {
      el.disabled = !ready;
    });
    const info = document.getElementById("productSearchInfo");
    if (info && !ready) info.textContent = "Đang tải dữ liệu...";
  }

  async function loadProducts(forOverview = false) {
    setProductSearchReady(false);
    try {
      // Một request dữ liệu duy nhất: sản phẩm + danh mục + biến thể + ảnh đã join sẵn.
      const products = await api("/products");
      setProducts(products);

      if (forOverview) {
        renderOverviewProducts();
      } else {
        renderProductsTable();
        renderOverviewProducts();
      }
    } catch (err) {
      toast("Lỗi tải sản phẩm: " + err.message, "error");
    } finally {
      setProductSearchReady(true);
    }
  }

  const PRODUCT_STOCK_FILTER_LABELS = {
    in: "Còn hàng",
    low: "Sắp hết",
    out: "Hết hàng",
  };

  function productFilterChips(filters) {
    const chips = [];
    if (filters.keyword)
      chips.push({ key: "keyword", text: `Từ khóa: "${filters.keyword}"` });
    if (filters.categoryId) {
      const catSel = document.getElementById("productFilterCategory");
      const catLabel =
        catSel?.selectedOptions?.[0]?.textContent?.trim() || filters.categoryId;
      chips.push({ key: "categoryId", text: `Danh mục: ${catLabel}` });
    }
    if (filters.material)
      chips.push({ key: "material", text: `Chất liệu: ${filters.material}` });
    if (filters.priceMax)
      chips.push({
        key: "priceMax",
        text: `Giá ≤ ${formatMoney(filters.priceMax)}`,
      });
    if (filters.stockStatus) {
      const stockLabel =
        PRODUCT_STOCK_FILTER_LABELS[filters.stockStatus] || filters.stockStatus;
      chips.push({ key: "stockStatus", text: `Tồn kho: ${stockLabel}` });
    }
    if (filters.status)
      chips.push({ key: "status", text: `Trạng thái: ${filters.status}` });
    return chips;
  }

  function renderProductFilterChips(filters) {
    const box = document.getElementById("productFilterChips");
    if (!box) return 0;
    const chips = productFilterChips(filters);
    box.textContent = "";
    chips.forEach((chip) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "adv-chip";
      btn.dataset.filter = chip.key;
      btn.setAttribute("aria-label", `Bỏ lọc ${chip.text}`);
      btn.append(chip.text);
      const x = document.createElement("span");
      x.className = "adv-chip-remove";
      x.setAttribute("aria-hidden", "true");
      x.textContent = "×";
      btn.append(x);
      box.append(btn);
    });
    return chips.length;
  }

  function clearProductFilter(key) {
    const fieldId = {
      keyword: "productSearch",
      categoryId: "productFilterCategory",
      material: "productFilterMaterial",
      priceMax: "productFilterPrice",
      stockStatus: "productFilterStock",
      status: "productFilterStatus",
    }[key];
    const field = fieldId && document.getElementById(fieldId);
    if (!field) return;
    field.value = "";
    renderProductsTable();
  }

  let selectedProductId = null;

  function openProductDetail() {
    const panel = document.getElementById("productDetailPanel");
    const layout = document.getElementById("productSplitLayout");
    if (panel) panel.hidden = false;
    if (layout) layout.classList.remove("no-detail");
    if (panel) {
      requestAnimationFrame(() => {
        panel.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    }
  }

  window.closeProductDetail = () => {
    selectedProductId = null;
    const panel = document.getElementById("productDetailPanel");
    const layout = document.getElementById("productSplitLayout");
    if (panel) panel.hidden = true;
    if (layout) layout.classList.add("no-detail");
    document
      .querySelectorAll("#productsTable .admin-row.selected-row")
      .forEach((r) => r.classList.remove("selected-row"));
  };

  function renderProductsTable() {
    const table = document.getElementById("productsTable");
    if (!table) return;
    const total = state.productMap ? state.productMap.size : 0;
    const filters = readProductFilters();
    const mode = readProductLogic();
    const rows = window.JewelsAdvancedSearch.filterRecords(
      state.productMap ? state.productMap.values() : [],
      filters,
      mode,
    );

    const info = document.getElementById("productSearchInfo");
    if (info) {
      info.textContent =
        rows.length === 0
          ? `Không có sản phẩm phù hợp (0/${total})`
          : `Tìm thấy ${rows.length}/${total} sản phẩm`;
    }

    const chipCount = renderProductFilterChips(filters);
    const clearBtn = document.getElementById("productClearFilters");
    if (clearBtn) clearBtn.hidden = chipCount === 0 && mode === "AND";

    // Sắp xếp trạng thái hiện hữu (Đang mở bán) xếp từ trên xuống dưới
    rows.sort((a, b) => {
      const getPrio = (p) => {
        const s = String(p.status || "").toLowerCase();
        if (s.includes("mở bán") || (p.isActive && p.stock > 0)) return 1;
        if (s.includes("hết hàng") || (p.isActive && p.stock <= 0)) return 2;
        return 3;
      };
      const diff = getPrio(a) - getPrio(b);
      if (diff !== 0) return diff;
      return (b.id || 0) - (a.id || 0);
    });

    if (rows.length === 0) {
      removePaginationBar("productsTable");
      table.innerHTML =
        '<div class="admin-empty">Không tìm thấy sản phẩm nào</div>';
      return;
    }

    const pageRows = paginateList(
      "productsTable",
      rows,
      "sản phẩm",
      renderProductsTable,
      JSON.stringify(filters) + mode,
    );

    const grid =
      "52px minmax(0, 1.75fr) minmax(0, 0.95fr) minmax(0, 1.05fr) minmax(0, 0.72fr) minmax(0, 1.05fr) minmax(0, 0.95fr)";
    table.innerHTML =
      buildRowHeader(
        [
          "Hình ảnh",
          "Tên sản phẩm",
          "Danh mục",
          "Giá niêm yết",
          "Tồn kho",
          "Trạng thái",
          "Thao tác",
        ],
        grid,
      ) +
      pageRows
        .map((item) => {
          const variantLabel = [
            ...new Set(
              (item.variants || [])
                .flatMap((v) => [v.material, v.gemstone])
                .filter(Boolean),
            ),
          ].join(" · ");
          return `
        <div class="admin-row ${String(selectedProductId) === String(item.id) ? "selected-row" : ""}" id="product-row-${item.id}" style="grid-template-columns: ${grid};">
          <img src="${item.image}" alt="" class="table-thumb">
          <div>
            <strong>${item.name}</strong>
            <small style="display:block; color:#888;">Mã: #PRO-${item.id}</small>
            ${variantLabel ? `<small style="display:block; color:#888;">${variantLabel}</small>` : ""}
          </div>
          <span>${item.category}</span>
          <strong style="color:var(--admin-gold);">${formatMoney(item.price)}</strong>
          <span style="font-weight:600;">${item.stock} cái</span>
          <span>${renderStatusBadge(item.status)}</span>
          <div class="table-actions">
            <button type="button" class="mini-btn" onclick="editProduct(${item.id})">Sửa</button>
            ${scopes.productStockOnly ? "" : `<button type="button" class="mini-btn danger" onclick="deleteProduct(${item.id})">Ẩn</button>`}
          </div>
        </div>
      `;
        })
        .join("");
  }

  function populateProductNameSelect(selectedName = "", isCreateMode = false) {
    const sel = document.getElementById("productNameSelect");
    const submitBtn = document.querySelector(
      '#productForm button[type="submit"]',
    );
    if (!sel) return;

    if (isCreateMode) {
      // Form thêm sản phẩm: chỉ hiện những sản phẩm mới đã xác nhận nhập kho và CHƯA có trong danh sách sản phẩm web
      const newProducts = (state.products || []).filter(
        (p) => isReceiptDraftProduct(p) && Number(p.stock || 0) > 0,
      );
      const names = Array.from(
        new Set(
          newProducts.map((p) => String(p.name || "").trim()).filter(Boolean),
        ),
      ).sort((a, b) => a.localeCompare(b, "vi"));

      if (names.length === 0) {
        sel.innerHTML =
          '<option value="">-- Không có sản phẩm mới nào --</option>';
        sel.value = "";
        sel.disabled = true;
        if (submitBtn) submitBtn.disabled = true;
        return;
      }

      sel.disabled = false;
      if (submitBtn) submitBtn.disabled = false;
      sel.innerHTML =
        '<option value="">-- Chọn sản phẩm mới đã nhập kho --</option>' +
        names
          .map((n) => `<option value="${esc(n)}">${esc(n)}</option>`)
          .join("");
      sel.value =
        selectedName && names.includes(selectedName) ? selectedName : "";
      return;
    }

    // Form cập nhật sản phẩm
    const listedProducts = (state.products || []).filter(
      (p) => !isReceiptDraftProduct(p),
    );
    const names = Array.from(
      new Set(
        listedProducts.map((p) => String(p.name || "").trim()).filter(Boolean),
      ),
    ).sort((a, b) => a.localeCompare(b, "vi"));
    if (selectedName && !names.includes(selectedName)) {
      names.unshift(selectedName);
    }
    sel.disabled = Boolean(scopes.productStockOnly);
    if (submitBtn) submitBtn.disabled = false;
    sel.innerHTML =
      '<option value="">-- Chọn tên sản phẩm --</option>' +
      names.map((n) => `<option value="${esc(n)}">${esc(n)}</option>`).join("");
    sel.value = selectedName || "";
  }

  function getProductVariantLabel(variant, index) {
    const details = [
      variant.material,
      variant.gemstone,
      variant.size != null && variant.size !== ""
        ? `Size ${variant.size}`
        : "",
    ].filter(Boolean);
    return details.length
      ? `Loại ${index + 1} · ${details.join(" · ")}`
      : `Loại ${index + 1}`;
  }

  function updateProductVariantSelect(product, preferredVariantId = "") {
    const wrap = document.getElementById("productVariantWrap");
    const select = document.getElementById("productVariantSelect");
    const stockInput = document.getElementById("productStockInput");
    if (!wrap || !select) return;

    const variants = product?.variants || [];
    select.innerHTML = "";
    if (variants.length === 0) {
      const option = document.createElement("option");
      option.value = "";
      option.textContent = "-- Chưa có loại sản phẩm --";
      select.appendChild(option);
      wrap.hidden = true;
      if (stockInput) stockInput.value = String(product?.stock || 0);
      return;
    }

    variants.forEach((variant, index) => {
      const option = document.createElement("option");
      option.value = String(variant.variant_id);
      option.textContent = getProductVariantLabel(variant, index);
      select.appendChild(option);
    });

    const preferred = String(preferredVariantId || "");
    select.value = variants.some(
      (variant) => String(variant.variant_id) === preferred,
    )
      ? preferred
      : String(variants[0].variant_id);
    wrap.hidden = variants.length < 2;

    const selected = variants.find(
      (variant) => String(variant.variant_id) === select.value,
    );
    if (stockInput) {
      stockInput.value = String(selected?.stock_quantity ?? product?.stock ?? 0);
    }
  }

  function getProductFormSource() {
    const form = document.getElementById("productForm");
    const productId = form?.querySelector('[name="id"]')?.value;
    if (productId) {
      return (state.products || []).find(
        (product) => String(product.id) === String(productId),
      );
    }
    const name = String(
      document.getElementById("productNameSelect")?.value || "",
    ).trim();
    return (state.products || []).find(
      (product) =>
        isReceiptDraftProduct(product) &&
        String(product.name || "").trim() === name,
    );
  }

  const productNameSelectEl = document.getElementById("productNameSelect");
  if (productNameSelectEl) {
    productNameSelectEl.addEventListener("change", () => {
      const chosen = String(productNameSelectEl.value || "").trim();
      const catSel = document.getElementById("productCategorySelect");
      if (!chosen) {
        updateProductVariantSelect(null);
        return;
      }
      const matched = getProductFormSource();
      updateProductVariantSelect(matched);
      if (catSel && matched && matched.categoryId != null) {
        const catVal = String(matched.categoryId);
        if (!Array.from(catSel.options).some((o) => o.value === catVal)) {
          const opt = document.createElement("option");
          opt.value = catVal;
          opt.textContent = matched.category || catVal;
          catSel.appendChild(opt);
        }
        catSel.value = catVal;
      }
    });
  }

  const productVariantSelect = document.getElementById("productVariantSelect");
  if (productVariantSelect) {
    productVariantSelect.addEventListener("change", () => {
      updateProductVariantSelect(getProductFormSource(), productVariantSelect.value);
    });
  }

  function setProductImagePreview(src = "") {
    const hidden = document.getElementById("productImageHidden");
    const img = document.getElementById("productImagePreview");
    const wrap = document.getElementById("productImagePreviewWrap");
    if (hidden) hidden.value = src || "";
    if (img && wrap) {
      if (src) {
        img.src = src;
        wrap.style.display = "block";
      } else {
        img.removeAttribute("src");
        wrap.style.display = "none";
      }
    }
  }

  const productImageUploadBtn = document.getElementById(
    "productImageUploadBtn",
  );
  const productImageFileInput = document.getElementById(
    "productImageFileInput",
  );
  if (productImageUploadBtn && productImageFileInput) {
    productImageUploadBtn.addEventListener("click", () =>
      productImageFileInput.click(),
    );
    productImageFileInput.addEventListener("change", (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const rawUrl = String(reader.result || "");
        if (rawUrl.length <= 75000) {
          setProductImagePreview(rawUrl);
          return;
        }
        const img = new Image();
        img.onload = () => {
          const maxDim = 720;
          const scale = Math.min(
            1,
            maxDim / Math.max(img.width || 1, img.height || 1),
          );
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          const ctx = canvas.getContext("2d");
          if (ctx) {
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            setProductImagePreview(canvas.toDataURL("image/jpeg", 0.8));
          } else {
            setProductImagePreview(rawUrl);
          }
        };
        img.src = rawUrl;
      };
      reader.readAsDataURL(file);
    });
  }

  window.editProduct = (id) => {
    const item = state.products.find((p) => String(p.id) === String(id));
    if (!item) return;
    selectedProductId = item.id;
    document
      .querySelectorAll("#productsTable .admin-row.selected-row")
      .forEach((r) => r.classList.remove("selected-row"));
    const activeRow = document.getElementById(`product-row-${item.id}`);
    if (activeRow) activeRow.classList.add("selected-row");
    const form = document.getElementById("productForm");
    form.querySelector('[name="id"]').value = item.id;
    populateProductNameSelect(item.name, false);
    updateProductVariantSelect(item, item.variants?.[0]?.variant_id);
    form.querySelector('[name="categoryId"]').value = item.categoryId || 1;
    form.querySelector('[name="price"]').value = item.price;
    form.querySelector('[name="description"]').value = item.description || "";
    setProductImagePreview(item.image || "");
    const statusWrap = document.getElementById("productStatusWrap");
    if (statusWrap) statusWrap.style.display = "";
    form.querySelector('[name="status"]').value = item.status || "Đang mở bán";
    document.getElementById("productFormTitle").textContent =
      "Cập nhật sản phẩm #" + item.id;
    openProductDetail();
  };

  window.deleteProduct = async (id) => {
    if (!confirm("Bạn có chắc muốn ẩn sản phẩm này khỏi cửa hàng?")) return;
    try {
      await api(`/products/${id}`, { method: "DELETE" });
      toast("Đã chuyển trạng thái sản phẩm!");
      loadProducts();
    } catch (err) {
      toast("Lỗi: " + err.message, "error");
    }
  };

  // ---------- 5. QUẢN LÝ HÓA ĐƠN ----------
  async function loadInvoices(keyword = "") {
    try {
      const data = await api("/invoices");
      state.invoices = data;
      renderInvoicesTable(keyword);
    } catch (err) {
      toast("Lỗi tải hóa đơn: " + err.message, "error");
    }
  }

  function renderInvoicesTable(keyword = "") {
    const table = document.getElementById("invoicesTable");
    if (!table) return;
    const filter = String(keyword || "").toLowerCase();
    const rows = state.invoices.filter(
      (i) =>
        i.code.toLowerCase().includes(filter) ||
        i.customer.toLowerCase().includes(filter) ||
        i.phone.toLowerCase().includes(filter),
    );

    if (rows.length === 0) {
      removePaginationBar("invoicesTable");
      table.innerHTML =
        '<div class="admin-empty">Không tìm thấy hóa đơn nào</div>';
      return;
    }

    const pageRows = paginateList(
      "invoicesTable",
      rows,
      "hóa đơn",
      () =>
        renderInvoicesTable(
          document.getElementById("invoiceSearch")?.value || "",
        ),
      filter,
    );

    // Giữ nguyên subform đang mở khi chuyển trang; chỉ ẩn nếu hóa đơn không còn tồn tại
    if (
      state.selectedInvoiceId &&
      !(state.invoices || []).some((r) => r.id === state.selectedInvoiceId)
    ) {
      state.selectedInvoiceId = null;
    }

    const grid =
      "minmax(110px, 1.1fr) minmax(140px, 1.3fr) minmax(110px, 1fr) minmax(130px, 1.2fr)";
    table.innerHTML =
      buildRowHeader(
        ["Mã hóa đơn", "Ngày xuất", "Thuế VAT", "Tổng tiền"],
        grid,
      ) +
      pageRows
        .map(
          (item) => `
        <div class="admin-row clickable-row ${state.selectedInvoiceId === item.id ? "selected-row" : ""}"
             id="invoice-row-${item.id}"
             onclick="selectInvoiceRow(${item.id})"
             style="grid-template-columns: ${grid};">
          <strong>${item.code}</strong>
          <div style="line-height:1.3;">${formatTableDateTime(item.date)}</div>
          <small style="color:#666;">${formatMoney(item.vatAmount)}</small>
          <strong style="color:var(--admin-green);">${formatMoney(item.amount)}</strong>
        </div>
      `,
        )
        .join("");

    renderInvoiceDetailPanel(state.selectedInvoiceId);
  }

  const INV_SESSION_KEY =
    "jewels_admin_inv_" + String(session?.token || "").slice(-12);
  try {
    const savedInvId = sessionStorage.getItem(INV_SESSION_KEY);
    if (savedInvId) state.selectedInvoiceId = Number(savedInvId) || null;
  } catch {}

  window.selectInvoiceRow = (id) => {
    state.selectedInvoiceId = id;
    try {
      sessionStorage.setItem(INV_SESSION_KEY, String(id));
    } catch {}
    const allRows = document.querySelectorAll("#invoicesTable .admin-row");
    allRows.forEach((r) => r.classList.remove("selected-row"));
    const activeRow = document.getElementById(`invoice-row-${id}`);
    if (activeRow) activeRow.classList.add("selected-row");
    renderInvoiceDetailPanel(id);
  };

  window.renderInvoiceDetailPanel = (id) => {
    const panel = document.getElementById("invoiceDetailPanel");
    const layout = document.getElementById("invoiceSplitLayout");
    if (!panel) return;
    const inv = id ? state.invoices.find((i) => i.id === id) : null;
    if (!inv) {
      panel.hidden = true;
      panel.innerHTML = "";
      if (layout) layout.classList.add("no-detail");
      return;
    }
    panel.hidden = false;
    if (layout) layout.classList.remove("no-detail");

    const items = inv.items || [];
    const totalQuantity = items.reduce(
      (acc, it) => acc + (Number(it.quantity) || 1),
      0,
    );
    const isVoid = Boolean(
      inv.isVoided ||
      String(inv.status).includes("thu hồi") ||
      String(inv.status).includes("Hoàn tiền"),
    );

    const resolveInvItemImg = (it) => {
      let url = it.image_url;
      if (!url && Array.isArray(state.products)) {
        const found = state.products.find(
          (p) =>
            String(p.name || "")
              .trim()
              .toLowerCase() ===
            String(it.product_name || "")
              .trim()
              .toLowerCase(),
        );
        if (found?.image) url = found.image;
      }
      if (!url) return "../shared/images/product-item1.jpg";
      if (
        url.startsWith("http://") ||
        url.startsWith("https://") ||
        url.startsWith("data:") ||
        url.startsWith("/") ||
        url.startsWith("../")
      ) {
        return url;
      }
      return "../" + url.replace(/^\.?\//, "");
    };

    const itemsHtml =
      items.length > 0
        ? items
            .map((it) => {
              const qty = Number(it.quantity || 1);
              const unitPrice = Number(it.unit_price || 0);
              const subtotalNum = Number(it.subtotal || qty * unitPrice);
              const origLine = unitPrice * qty;
              const itemDisc =
                origLine > subtotalNum ? origLine - subtotalNum : 0;
              const specs = [
                it.material,
                it.gemstone,
                it.size != null && it.size !== "" ? `Size ${it.size}` : null,
              ]
                .filter(Boolean)
                .join(" · ");

              return `
            <div class="inv-sf-prod-row">
              <div class="inv-sf-prod-cell">
                <img class="inv-sf-prod-thumb" src="${escPromoHtml(resolveInvItemImg(it))}" alt="${escPromoHtml(it.product_name || "Trang sức")}" onerror="this.src='../shared/images/product-item1.jpg'" />
                <div class="inv-sf-prod-info">
                  <span class="inv-sf-prod-name">${escPromoHtml(it.product_name || "Trang sức cao cấp")}</span>
                  ${specs ? `<span class="inv-sf-prod-spec">${escPromoHtml(specs)}</span>` : ""}
                </div>
              </div>
              <div class="inv-sf-qty-cell">${qty} Món</div>
              <div class="inv-sf-price-cell">
                <span class="inv-sf-price-orig">Gốc: ${formatMoney(unitPrice)}</span>
                <span class="inv-sf-price-disc ${itemDisc > 0 ? "has-disc" : ""}">
                  ${itemDisc > 0 ? `-${formatMoney(itemDisc)}` : "Không giảm giá"}
                </span>
              </div>
              <div class="inv-sf-sub-cell">${formatMoney(subtotalNum)}</div>
            </div>
          `;
            })
            .join("")
        : `<div class="inv-sf-empty-row">Hóa đơn dịch vụ / Mua sắm lẻ tại quầy</div>`;

    const productDiscTotal = items.reduce((s, it) => {
      const orig = Number(it.unit_price || 0) * Number(it.quantity || 1);
      const sub = Number(it.subtotal || orig);
      return s + Math.max(0, orig - sub);
    }, 0);
    const totalDiscount = Number(inv.discountAmount || 0);
    const hasVoucher = Boolean(inv.voucherCode);
    const voucherDisc = hasVoucher ? totalDiscount : 0;
    const invoiceDisc = hasVoucher ? 0 : totalDiscount;
    const grandDiscount = productDiscTotal + totalDiscount;

    panel.innerHTML = `
      <div class="inv-sf-wrap">
        <div class="inv-sf-topbar">
          <div class="inv-sf-topbar-left">
            <h3 class="inv-sf-title">Chi tiết ${escPromoHtml(inv.code)}</h3>
            ${isVoid ? `<span class="inv-sf-void-tag">Đã thu hồi / Hoàn tiền</span>` : ""}
          </div>
          <button type="button" class="inv-sf-pdf-btn" onclick="printInvoiceDetail(${inv.id})">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/>
            </svg>
            <span>Xuất PDF</span>
          </button>
        </div>

        <div class="inv-sf-body">
          ${
            isVoid
              ? `
            <div class="inv-doc-void-banner">
              <strong>⚠️ Hóa đơn đã thu hồi / hủy bỏ</strong> — Đơn hàng đã hoàn trả và hoàn tiền cho khách.
            </div>
          `
              : ""
          }

          <!-- KHỐI 1: TỔNG KẾT THANH TOÁN -->
          <section class="inv-sf-card">
            <div class="inv-sf-card-head">
              <span class="inv-sf-card-title is-pay">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="20" height="14" x="2" y="5" rx="2"/><circle cx="12" cy="12" r="2.5"/></svg>
                Tổng kết thanh toán
              </span>
              <span class="inv-sf-total-inline">
                <span class="inv-sf-total-lbl"></span>
                <strong class="inv-sf-total-val">${formatMoney(inv.amount)}</strong>
              </span>
            </div>
          </section>

          <!-- KHỐI 2: SẢN PHẨM TRONG HÓA ĐƠN -->
          <section class="inv-sf-card">
            <div class="inv-sf-card-head">
              <span class="inv-sf-card-title is-prod">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m7.5 4.27 9 5.15"/><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/></svg>
                Sản phẩm trong hóa đơn
              </span>
              <span class="inv-sf-card-meta">${items.length} loại · ${totalQuantity} sản phẩm</span>
            </div>

            <div class="inv-sf-table-head">
              <span>Sản phẩm</span>
              <span>SL</span>
              <span>Đơn giá / Giảm giá</span>
              <span style="text-align:right;">Thành tiền</span>
            </div>
            <div class="inv-sf-prod-list">${itemsHtml}</div>
          </section>

          <!-- KHỐI 3: THÔNG TIN CHUNG -->
          <section class="inv-sf-card">
            <div class="inv-sf-card-head">
              <span class="inv-sf-card-title is-info">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
                Thông tin chung
              </span>
              <span class="inv-sf-card-meta">${formatDateTime(inv.date)}</span>
            </div>

            <div class="inv-sf-info-grid">
              <div class="inv-sf-kv">
                <span class="inv-sf-k">Khách hàng</span>
                <strong class="inv-sf-v">${escPromoHtml(inv.customer)}</strong>
              </div>
              <div class="inv-sf-kv">
                <span class="inv-sf-k">Số điện thoại</span>
                <strong class="inv-sf-v">${escPromoHtml(inv.phone || "Không có SĐT")}</strong>
              </div>
              <div class="inv-sf-kv is-full">
                <span class="inv-sf-k">Địa chỉ</span>
                <strong class="inv-sf-v">${escPromoHtml(inv.address || "Mua trực tiếp tại showroom")}</strong>
              </div>
              <div class="inv-sf-kv">
                <span class="inv-sf-k">Phương thức thanh toán</span>
                <strong class="inv-sf-v">${escPromoHtml(inv.paymentMethod || "Chuyển khoản VietQR")}</strong>
              </div>
              <div class="inv-sf-kv">
                <span class="inv-sf-k">Mã đơn liên kết</span>
                <strong class="inv-sf-v">${escPromoHtml(inv.orderCode || "Bán lẻ tại quầy")}</strong>
              </div>
            </div>
          </section>
        </div>

        <div class="inv-sf-footer">
          <span class="inv-sf-footer-lbl">Xử lý đơn hàng</span>
          <span class="inv-sf-footer-status ${isVoid ? "is-void" : ""}">
            ${escPromoHtml(inv.orderStatusLabel || (isVoid ? "Đã hoàn tiền" : "Hoàn thành"))}
          </span>
        </div>
      </div>
    `;
  };

  window.printInvoiceDetail = (id) => {
    const inv = state.invoices.find((i) => i.id === id);
    if (!inv) return;
    const printWindow = window.open("", "_blank", "width=800,height=700");
    if (!printWindow) {
      alert("Trình duyệt đã chặn cửa sổ in. Vui lòng cho phép popup.");
      return;
    }
    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>Hóa đơn ${inv.code}</title>
        <style>
          body { font-family: 'Segoe UI', Arial, sans-serif; padding: 30px; color: #222; }
          .inv-header { display: flex; justify-content: space-between; border-bottom: 2px solid #b98a3e; padding-bottom: 15px; margin-bottom: 20px; }
          .logo { font-size: 22px; font-weight: 700; color: #1b382b; }
          table { width: 100%; border-collapse: collapse; margin: 20px 0; }
          th, td { border: 1px solid #ddd; padding: 10px; text-align: left; font-size: 13px; }
          th { background: #f8f6f0; }
          .text-right { text-align: right; }
          .total-box { margin-top: 20px; float: right; width: 320px; }
          .total-box div { display: flex; justify-content: space-between; padding: 4px 0; font-size: 13px; }
          .total-final { font-size: 16px; font-weight: 700; color: #1b382b; border-top: 1px solid #333; margin-top: 6px; padding-top: 6px; }
          @media print {
            button { display: none; }
          }
        </style>
      </head>
      <body>
        <div class="inv-header">
          <div>
            <div class="logo">SAIGON JEWELRY</div>
            <p style="margin: 4px 0; font-size: 12px; color: #666;">Trụ sở chính: TP. Hồ Chí Minh | MST: 0312345678</p>
          </div>
          <div style="text-align: right;">
            <h2 style="margin: 0; font-size: 18px; color: #b98a3e;">HÓA ĐƠN BÁN HÀNG</h2>
            <p style="margin: 4px 0; font-weight: 600;">Số: ${inv.code}</p>
            <p style="margin: 0; font-size: 12px; color: #666;">Ngày: ${formatDate(inv.date)}</p>
          </div>
        </div>
        <div>
          <p><strong>Khách hàng:</strong> ${inv.customer}</p>
          <p><strong>Số điện thoại:</strong> ${inv.phone || "--"}</p>
          <p><strong>Địa chỉ:</strong> ${inv.address || "Tại quầy"}</p>
        </div>
        <table>
          <thead>
            <tr>
              <th>STT</th>
              <th>Mặt hàng</th>
              <th class="text-right">SL</th>
              <th class="text-right">Đơn giá</th>
              <th class="text-right">Thành tiền</th>
            </tr>
          </thead>
          <tbody>
            ${
              inv.items && inv.items.length
                ? inv.items
                    .map(
                      (it, idx) => `
              <tr>
                <td>${idx + 1}</td>
                <td>${it.product_name || "Trang sức cao cấp"}</td>
                <td class="text-right">${it.quantity}</td>
                <td class="text-right">${formatMoney(it.unit_price || it.subtotal / it.quantity)}</td>
                <td class="text-right">${formatMoney(it.subtotal || it.quantity * (it.unit_price || 0))}</td>
              </tr>
            `,
                    )
                    .join("")
                : `
              <tr>
                <td>1</td>
                <td>Sản phẩm trang sức mua lẻ tại quầy</td>
                <td class="text-right">1</td>
                <td class="text-right">${formatMoney(inv.amount - (inv.vatAmount || 0))}</td>
                <td class="text-right">${formatMoney(inv.amount - (inv.vatAmount || 0))}</td>
              </tr>
            `
            }
          </tbody>
        </table>
        <div class="total-box">
          <div><span>Tạm tính tiền hàng:</span> <span>${formatMoney(inv.subtotal)}</span></div>
          ${inv.discountAmount > 0 ? `<div><span>Chiết khấu Voucher:</span> <span>-${formatMoney(inv.discountAmount)}</span></div>` : ""}
          
          <div><span>Phí vận chuyển:</span> <span>${inv.shippingFee > 0 ? formatMoney(inv.shippingFee) : "Miễn phí"}</span></div>
          <div class="total-final"><span>Tổng cộng thanh toán:</span> <span>${formatMoney(inv.amount)}</span></div>
          <div style="text-align:right; font-size:11px; color:#64748b; font-style:italic; margin-top:3px;">
            (Đã bao gồm thuế VAT)
          </div>
        </div>
        <div style="clear: both; padding-top: 40px; text-align: center; color: #777; font-size: 12px;">
          <p>Cảm ơn quý khách đã tin tưởng và ủng hộ Saigon Jewelry!</p>
          <button onclick="window.print()" style="margin-top: 15px; padding: 8px 18px; cursor: pointer; background: #1b382b; color: #fff; border: none; border-radius: 4px;">In ngay</button>
        </div>
      </body>
      </html>
    `);
    printWindow.document.close();
  };

  window.viewInvoiceDetail = (id) => {
    selectInvoiceRow(id);
  };

  // ---------- 6. QUẢN LÝ KHUYẾN MÃI (MASTER-DETAIL GIỐNG MẪU: HOVER XEM NHANH, CLICK ĐỂ GHIM) ----------
  state.currentPromoType = "all";
  state.currentPromoStatus = "all";
  state.promoPinnedId = null;
  state.promoPreviewId = null;
  state.promoSelectedIds = new Set();
  state.promoPickedProductIds = new Set();
  state.promoPickedVariantIds = new Set();
  state.promoPickerFilter = "";
  state.issueSelectedCustomerIds = new Set();

  const PROMO_ICONS = {
    edit: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 1 1 3 3L7 19l-4 1 1-4Z"/></svg>',
    pause:
      '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><line x1="10" y1="9" x2="10" y2="15"/><line x1="14" y1="9" x2="14" y2="15"/></svg>',
    play: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><polygon points="10 8 16 12 10 16 10 8" fill="currentColor" stroke="none"/></svg>',
    trash:
      '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>',
    pin: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></svg>',
    close:
      '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>',
    cube: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m7.5 4.27 9 5.15"/><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/></svg>',
    invoice:
      '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="14" x="3" y="5" rx="2"/><path d="M3 10h18"/><path d="M7 15h4"/></svg>',
    voucher:
      '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z"/><path d="M13 5v2"/><path d="M13 17v2"/><path d="M13 11v2"/></svg>',
  };

  function escPromoHtml(str) {
    return String(str ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
  }

  function formatPromoShortDate(dateStr, isEnd = false) {
    if (!dateStr) return isEnd ? "Không giới hạn" : "--";
    const raw = String(dateStr).trim();
    const dtMatch = raw.match(/^(\d{4})-(\d{2})-(\d{2})[T\s](\d{2}):(\d{2})/);
    if (dtMatch) {
      return `${dtMatch[4]}:${dtMatch[5]} ${parseInt(dtMatch[3], 10)}/${parseInt(dtMatch[2], 10)}/${dtMatch[1].slice(2)}`;
    }
    const s = raw.slice(0, 10);
    const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return formatDate(dateStr);
    const yy = m[1].slice(2);
    const mm = parseInt(m[2], 10);
    const dd = parseInt(m[3], 10);
    return `${isEnd ? "23:59" : "00:00"} ${dd}/${mm}/${yy}`;
  }

  function formatPromoDiscountVal(type, value) {
    const val = Number(value || 0);
    return type === "fixed" ? formatMoney(val) : `${val}%`;
  }

  function resolvePromoImg(url) {
    if (!url) return "../shared/images/product-item1.jpg";
    if (
      url.startsWith("http://") ||
      url.startsWith("https://") ||
      url.startsWith("data:") ||
      url.startsWith("/") ||
      url.startsWith("../")
    ) {
      return url;
    }
    return "../" + url.replace(/^\.?\//, "");
  }

  const PROMO_SUB_META = {
    all: {
      eyebrow: "KHUYẾN MÃI",
      topbarTitle: "Chương trình khuyến mãi",
      sectionTitle: "Chương trình khuyến mãi",
      sectionDesc:
        "Quản lý tập trung ưu đãi sản phẩm, chiết khấu hóa đơn và voucher khách hàng.",
      createLabel: "Tạo chương trình",
    },
    product: {
      eyebrow: "CHƯƠNG TRÌNH KHUYẾN MÃI",
      topbarTitle: "Giảm sản phẩm",
      sectionTitle: "Giảm giá sản phẩm",
      sectionDesc:
        "Ưu đãi giảm trực tiếp trên từng sản phẩm hoặc danh mục trang sức.",
      createLabel: "Tạo giảm sản phẩm",
    },
    invoice: {
      eyebrow: "CHƯƠNG TRÌNH KHUYẾN MÃI",
      topbarTitle: "Giảm hóa đơn",
      sectionTitle: "Giảm giá hóa đơn",
      sectionDesc:
        "Chiết khấu tự động theo các bậc giá trị đơn hàng (tính sau giảm sản phẩm).",
      createLabel: "Tạo giảm hóa đơn",
    },
    voucher: {
      eyebrow: "CHƯƠNG TRÌNH KHUYẾN MÃI",
      topbarTitle: "Voucher",
      sectionTitle: "Quản lý Voucher",
      sectionDesc:
        "Mã giảm giá công khai hoặc phát riêng cho từng khách hàng thân thiết.",
      createLabel: "Tạo voucher",
    },
    combo: {
      eyebrow: "CHƯƠNG TRÌNH KHUYẾN MÃI",
      topbarTitle: "Khuyến mãi tổng hợp",
      sectionTitle: "Khuyến mãi tổng hợp",
      sectionDesc:
        "Các chương trình kết hợp từ 2 hình thức ưu đãi trở lên (sản phẩm, hóa đơn, voucher).",
      createLabel: "Tạo chương trình tổng hợp",
    },
  };

  function syncPromoSubSectionUI(type = state.currentPromoType || "all") {
    const sub = PROMO_SUB_META[type] ? type : "all";
    state.currentPromoType = sub;
    const meta = PROMO_SUB_META[sub];

    const titleEl = document.getElementById("promoSectionTitle");
    const descEl = document.getElementById("promoSectionDesc");
    const btnLbl = document.getElementById("promoCreateBtnLabel");
    const typeStrip = document.getElementById("promoTypeStrip");
    if (titleEl) titleEl.textContent = meta.sectionTitle;
    if (descEl) descEl.textContent = meta.sectionDesc;
    if (btnLbl) btnLbl.textContent = meta.createLabel;
    if (typeStrip) typeStrip.hidden = sub !== "all";

    document.querySelectorAll(".promo-filter-btn").forEach((btn) => {
      btn.classList.toggle(
        "active",
        btn.getAttribute("data-promo-type") === sub,
      );
    });
    document
      .querySelectorAll(".admin-nav-subitem[data-promo-sub]")
      .forEach((el) => {
        el.classList.toggle(
          "is-sub-active",
          el.getAttribute("data-promo-sub") === sub,
        );
      });
  }

  window.filterPromotionType = (type) => {
    const sub = PROMO_SUB_META[type] ? type : "all";
    const targetHash = sub === "all" ? "promotions" : `promotions-${sub}`;
    if (window.location.hash.replace("#", "") !== targetHash) {
      history.pushState(null, "", "#" + targetHash);
    }
    state.promoPinnedId = null;
    state.promoPreviewId = null;
    syncPromoSubSectionUI(sub);
    const meta = PROMO_SUB_META[sub];
    const eb = document.getElementById("topbarEyebrow");
    const tt = document.getElementById("topbarTitle");
    if (eb) eb.textContent = meta.eyebrow;
    if (tt) animateTopbarTitle(meta.topbarTitle);
    const searchVal = document.getElementById("promotionSearch")?.value || "";
    renderPromotionsTable(searchVal);
  };

  const promoStatusSel = document.getElementById("promotionStatusFilter");
  if (promoStatusSel) {
    promoStatusSel.addEventListener("change", () => {
      state.promoStatusFromKpi = false;
      state.currentPromoStatus = promoStatusSel.value || "all";
      document
        .querySelectorAll("#promoKpiStrip .promo-kpi-card")
        .forEach((card) => {
          const k = card.getAttribute("data-kpi-status");
          card.classList.toggle(
            "is-active",
            k === state.currentPromoStatus ||
              (k === "paused" && state.currentPromoStatus === "expired"),
          );
        });
      renderPromotionsTable(
        document.getElementById("promotionSearch")?.value || "",
      );
    });
  }

  const promoSearchBtn = document.getElementById("promotionSearchBtn");
  if (promoSearchBtn) {
    promoSearchBtn.addEventListener("click", () => {
      renderPromotionsTable(
        document.getElementById("promotionSearch")?.value || "",
      );
    });
  }

  window.togglePromoRuleSection = (kind) => {
    const map = {
      product: {
        cb: "promoEnableProduct",
        body: "promoFieldProduct",
        box: "promoRuleBoxProduct",
      },
      invoice: {
        cb: "promoEnableInvoice",
        body: "promoFieldInvoice",
        box: "promoRuleBoxInvoice",
      },
      voucher: {
        cb: "promoEnableVoucher",
        body: "promoFieldVoucher",
        box: "promoRuleBoxVoucher",
      },
    };
    const cfg = map[kind];
    if (!cfg) return;
    const cb = document.getElementById(cfg.cb);
    const body = document.getElementById(cfg.body);
    const box = document.getElementById(cfg.box);
    const enabled = Boolean(cb?.checked);
    if (body) body.hidden = !enabled;
    if (box) box.classList.toggle("is-enabled", enabled);

    if (kind === "invoice" && enabled) {
      const tiersBox = document.getElementById("promoInvoiceTiersList");
      if (tiersBox && tiersBox.children.length === 0) {
        addPromoInvoiceTierRow(10000000, 5);
      }
    }
    if (kind === "product" && enabled) {
      renderPromoProductChecklist(state.promoPickerFilter || "");
    }
    if (kind === "voucher" && enabled) {
      ensureCustomersForPromoModal();
    }
  };

  window.handlePromoScopeChange = (scope) => {
    const catWrap = document.getElementById("promoCategoryWrap");
    const prodWrap = document.getElementById("promoProductWrap");
    if (catWrap) catWrap.hidden = scope !== "category";
    if (prodWrap) prodWrap.hidden = scope === "category";
  };

  window.filterPromoProductPicker = (q) => {
    state.promoPickerFilter = q || "";
    renderPromoProductChecklist(state.promoPickerFilter);
  };

  function getProductActiveVariants(p) {
    const vars = Array.isArray(p?.variants)
      ? p.variants.filter((v) => v && v.is_active !== false)
      : [];
    return vars.slice().sort((a, b) => {
      const sA =
        a.size != null && a.size !== ""
          ? Number(a.size)
          : Number.MAX_SAFE_INTEGER;
      const sB =
        b.size != null && b.size !== ""
          ? Number(b.size)
          : Number.MAX_SAFE_INTEGER;
      if (sA !== sB) return sA - sB;
      return Number(a.variant_id) - Number(b.variant_id);
    });
  }

  function formatAdminVariantSizeLabel(v) {
    if (!v) return "Mặc định";
    if (v.size != null && v.size !== "") return `Size ${Number(v.size)}`;
    const parts = [v.material, v.gemstone].filter(Boolean);
    return parts.length ? parts.join(" · ") : `Phiên bản #${v.variant_id}`;
  }

  function syncPromoPickedSummary() {
    const prodSet = new Set();
    const products = state.products || [];
    products.forEach((p) => {
      const vars = getProductActiveVariants(p);
      if (
        vars.some((v) => state.promoPickedVariantIds.has(Number(v.variant_id)))
      ) {
        prodSet.add(Number(p.id));
      }
    });
    state.promoPickedProductIds = prodSet;
    const cnt = document.getElementById("promoPickedProductsCount");
    if (cnt) {
      const pCount = prodSet.size;
      const vCount = state.promoPickedVariantIds.size;
      cnt.textContent =
        vCount > 0 ? `${pCount} SP · ${vCount} size/phiên bản` : "0";
    }
  }

  window.togglePromoPickedProduct = (prodId, checked) => {
    const idNum = Number(prodId);
    const prod = (state.products || []).find((p) => Number(p.id) === idNum);
    const vars = prod ? getProductActiveVariants(prod) : [];
    if (vars.length > 0) {
      vars.forEach((v) => {
        const vid = Number(v.variant_id);
        if (checked) state.promoPickedVariantIds.add(vid);
        else state.promoPickedVariantIds.delete(vid);
      });
    }
    if (checked) state.promoPickedProductIds.add(idNum);
    else state.promoPickedProductIds.delete(idNum);
    syncPromoPickedSummary();
    renderPromoProductChecklist(state.promoPickerFilter || "");
  };

  window.togglePromoPickedVariant = (prodId, variantId, checked) => {
    const vid = Number(variantId);
    if (checked) state.promoPickedVariantIds.add(vid);
    else state.promoPickedVariantIds.delete(vid);
    syncPromoPickedSummary();
    renderPromoProductChecklist(state.promoPickerFilter || "");
  };

  function renderPromoProductChecklist(query = "") {
    const box = document.getElementById("promoProductChecklist");
    syncPromoPickedSummary();
    if (!box) return;
    const products = state.products || [];
    const q = String(query || "")
      .trim()
      .toLowerCase();
    const filtered = products.filter(
      (p) =>
        !q ||
        String(p.name || "")
          .toLowerCase()
          .includes(q) ||
        String(p.category || "")
          .toLowerCase()
          .includes(q) ||
        getProductActiveVariants(p).some((v) =>
          formatAdminVariantSizeLabel(v).toLowerCase().includes(q),
        ),
    );
    if (!filtered.length) {
      box.innerHTML =
        '<div style="padding:14px; text-align:center; font-size:12px; color:#6b7280;">Không tìm thấy sản phẩm phù hợp.</div>';
      return;
    }
    box.innerHTML = filtered
      .map((p) => {
        const vars = getProductActiveVariants(p);
        const pickedVars = vars.filter((v) =>
          state.promoPickedVariantIds.has(Number(v.variant_id)),
        );
        const allChecked =
          vars.length > 0
            ? pickedVars.length === vars.length
            : state.promoPickedProductIds.has(Number(p.id));
        const someChecked =
          vars.length > 1 &&
          pickedVars.length > 0 &&
          pickedVars.length < vars.length;

        if (vars.length > 1) {
          const prices = vars.map((v) => Number(v.price ?? p.price ?? 0));
          const minP = Math.min(...prices);
          const maxP = Math.max(...prices);
          const priceTxt =
            minP !== maxP
              ? `${formatMoney(minP)} – ${formatMoney(maxP)}`
              : formatMoney(minP);
          const statusChip = allChecked
            ? `<span class="promo-pick-size-badge is-all">Tất cả ${vars.length} size</span>`
            : someChecked
              ? `<span class="promo-pick-size-badge is-partial">${pickedVars.length}/${vars.length} size</span>`
              : `<span class="promo-pick-size-badge is-idle">${vars.length} size</span>`;

          const chipsHtml = `
            <button type="button" class="promo-size-chip is-all ${allChecked ? "is-selected" : ""}" onclick="togglePromoPickedProduct(${p.id}, ${!allChecked})">
              ${allChecked ? "✓ " : ""}Tất cả size
            </button>
            ${vars
              .map((v) => {
                const vid = Number(v.variant_id);
                const isSel = state.promoPickedVariantIds.has(vid);
                const lbl = formatAdminVariantSizeLabel(v);
                return `
                <button type="button" class="promo-size-chip ${isSel ? "is-selected" : ""}" onclick="togglePromoPickedVariant(${p.id}, ${vid}, ${!isSel})" title="${escPromoHtml(lbl)} · ${formatMoney(v.price)}">
                  ${isSel ? "✓ " : ""}${escPromoHtml(lbl)} <span class="promo-size-chip-price">${formatMoney(v.price)}</span>
                </button>`;
              })
              .join("")}
          `;

          return `
          <div class="promo-pick-group ${allChecked || someChecked ? "has-selection" : ""}">
            <label class="promo-pick-item">
              <input type="checkbox" value="${p.id}" ${allChecked ? "checked" : ""} ${someChecked ? 'data-indeterminate="1"' : ""} onchange="togglePromoPickedProduct(${p.id}, this.checked)" />
              <img class="promo-pick-thumb" src="${escPromoHtml(resolvePromoImg(p.image))}" alt="" onerror="this.src='../shared/images/product-item1.jpg'" />
              <span class="promo-pick-info">
                <span class="promo-pick-head-line">
                  <span class="promo-pick-name">${escPromoHtml(p.name)}</span>
                  ${statusChip}
                </span>
                <span class="promo-pick-price">${priceTxt} · ${escPromoHtml(p.category || "Trang sức")}</span>
              </span>
            </label>
            <div class="promo-pick-variants">${chipsHtml}</div>
          </div>`;
        }

        const singleVar = vars[0] || null;
        const singleSizeTxt =
          singleVar && singleVar.size != null && singleVar.size !== ""
            ? ` · Size ${Number(singleVar.size)}`
            : "";
        return `
        <label class="promo-pick-item">
          <input type="checkbox" value="${p.id}" ${allChecked ? "checked" : ""} onchange="togglePromoPickedProduct(${p.id}, this.checked)" />
          <img class="promo-pick-thumb" src="${escPromoHtml(resolvePromoImg(p.image))}" alt="" onerror="this.src='../shared/images/product-item1.jpg'" />
          <span class="promo-pick-info">
            <span class="promo-pick-name">${escPromoHtml(p.name)}</span>
            <span class="promo-pick-price">${formatMoney(singleVar?.price ?? p.price)}${singleSizeTxt} · ${escPromoHtml(p.category || "Trang sức")}</span>
          </span>
        </label>
      `;
      })
      .join("");

    box.querySelectorAll('input[data-indeterminate="1"]').forEach((cb) => {
      cb.indeterminate = true;
    });
  }

  // ----- BẬC HÓA ĐƠN CHI TIẾT 6 TRƯỜNG (GIỐNG MẪU) -----
  function refreshPromoTierTitles() {
    document
      .querySelectorAll("#promoInvoiceTiersList .promo-tier-card")
      .forEach((card, idx) => {
        const used = Number(card.dataset.used || 0);
        const titleEl = card.querySelector(".promo-tier-card-title");
        if (titleEl) titleEl.textContent = `Bậc ${idx + 1} · Đã dùng ${used}`;
      });
  }

  window.handlePromoDiscountTypeUI = (scope, triggerEl = null) => {
    if (scope === "product") {
      const t =
        document.getElementById("promoProductDiscountType")?.value || "percent";
      const valInp = document.getElementById("promoProductDiscountInput");
      const maxWrap = document.getElementById("promoProductMaxWrap");
      if (valInp) valInp.placeholder = t === "fixed" ? "50000" : "10";
      if (maxWrap) maxWrap.style.opacity = t === "fixed" ? "0.5" : "1";
    } else if (scope === "voucher") {
      const t =
        document.getElementById("promoVoucherDiscountType")?.value || "percent";
      const valInp = document.getElementById("promoVoucherDiscountInput");
      const maxWrap = document.getElementById("promoVoucherMaxWrap");
      if (valInp) valInp.placeholder = t === "fixed" ? "20000" : "10";
      if (maxWrap) maxWrap.style.opacity = t === "fixed" ? "0.5" : "1";
    } else if (scope === "tier" && triggerEl) {
      const card = triggerEl.closest(".promo-tier-card");
      if (!card) return;
      const t = triggerEl.value || "percent";
      const valInp = card.querySelector(".promo-tier-val");
      const maxWrap = card.querySelector(".promo-tier-max-wrap");
      if (valInp) valInp.placeholder = t === "fixed" ? "50000" : "10";
      if (maxWrap) maxWrap.style.opacity = t === "fixed" ? "0.5" : "1";
    }
  };

  window.addPromoInvoiceTierRow = (tierData = null) => {
    const list = document.getElementById("promoInvoiceTiersList");
    if (!list) return;
    const d =
      typeof tierData === "object" && tierData !== null
        ? tierData
        : {
            minTotalPrice:
              tierData !== null && tierData !== "" ? Number(tierData) : 0,
            maxTotalPrice: "",
            discountType: "percent",
            discountValue: 10,
            maxDiscount: "",
            usageLimit: "",
            timesUsed: 0,
          };
    const idx = list.children.length + 1;
    const card = document.createElement("div");
    card.className = "promo-tier-card";
    card.dataset.used = String(d.timesUsed || 0);
    card.innerHTML = `
      <div class="promo-tier-card-head">
        <span class="promo-tier-card-title">Bậc ${idx} · Đã dùng ${d.timesUsed || 0}</span>
        <button type="button" class="promo-tier-del-btn" title="Xóa bậc" onclick="removePromoInvoiceTierRow(this)">${PROMO_ICONS.trash}</button>
      </div>
      <div class="promo-form-grid-2">
        <label class="promo-field">
          <span>Từ (đ) <em class="req">*</em></span>
          <input type="number" class="promo-tier-min" min="0" step="10000" value="${d.minTotalPrice ?? 0}" placeholder="0" />
        </label>
        <label class="promo-field">
          <span>Đến, không bao gồm (đ)</span>
          <input type="number" class="promo-tier-max" min="0" step="10000" value="${d.maxTotalPrice != null ? d.maxTotalPrice : ""}" placeholder="Không giới hạn" />
        </label>
      </div>
      <div class="promo-form-grid-2">
        <label class="promo-field">
          <span>Loại giảm</span>
          <select class="promo-tier-type" onchange="handlePromoDiscountTypeUI('tier', this)">
            <option value="percent" ${d.discountType !== "fixed" ? "selected" : ""}>Phần trăm (%)</option>
            <option value="fixed" ${d.discountType === "fixed" ? "selected" : ""}>Số tiền cố định (đ)</option>
          </select>
        </label>
        <label class="promo-field">
          <span>Mức giảm <em class="req">*</em></span>
          <input type="number" class="promo-tier-val" min="1" value="${d.discountValue ?? d.discountPercentage ?? 10}" placeholder="10" />
        </label>
      </div>
      <div class="promo-form-grid-2">
        <label class="promo-field promo-tier-max-wrap" style="opacity:${d.discountType === "fixed" ? "0.5" : "1"};">
          <span>Giảm tối đa (đ)</span>
          <input type="number" class="promo-tier-maxdisc" min="0" step="10000" value="${d.maxDiscount != null ? d.maxDiscount : ""}" placeholder="Không giới hạn" />
        </label>
        <label class="promo-field">
          <span>Giới hạn lượt dùng</span>
          <input type="number" class="promo-tier-limit" min="1" value="${d.usageLimit != null ? d.usageLimit : ""}" placeholder="Không giới hạn" />
        </label>
      </div>
    `;
    list.appendChild(card);
    refreshPromoTierTitles();
  };

  window.removePromoInvoiceTierRow = (btn) => {
    const list = document.getElementById("promoInvoiceTiersList");
    if (!list) return;
    const card = btn.closest(".promo-tier-card");
    if (card) card.remove();
    if (list.children.length === 0) addPromoInvoiceTierRow();
    else refreshPromoTierTitles();
  };

  // ----- BỘ CHỌN KHÁCH HÀNG TÍCH HỢP TRONG CARD VOUCHER -----
  state.promoModalCustSelectedIds = new Set();
  state.promoModalCustAlreadyIds = new Set();
  state.promoModalCustSearch = "";
  state.promoModalCustPage = 1;
  const PROMO_MODAL_CUST_PAGE_SIZE = 10;

  async function ensureCustomersForPromoModal() {
    if (!state.customers || state.customers.length === 0) {
      const box = document.getElementById("promoModalCustomerList");
      if (box)
        box.innerHTML =
          '<div style="padding:14px; text-align:center; font-size:12.5px; color:#6b7280;">Đang tải danh sách khách hàng...</div>';
      try {
        const custs = await api("/customers");
        state.customers = Array.isArray(custs) ? custs : [];
      } catch {}
    }
    renderPromoModalCustomerList();
  }

  function getFilteredPromoModalCustomers() {
    const q = String(state.promoModalCustSearch || "")
      .trim()
      .toLowerCase();
    return (state.customers || []).filter((c) => {
      if (!q) return true;
      return (
        String(c.name || "")
          .toLowerCase()
          .includes(q) ||
        String(c.email || "")
          .toLowerCase()
          .includes(q) ||
        String(c.phone || "")
          .toLowerCase()
          .includes(q)
      );
    });
  }

  window.filterPromoModalCustomers = (q) => {
    state.promoModalCustSearch = q || "";
    state.promoModalCustPage = 1;
    renderPromoModalCustomerList();
  };

  window.togglePromoModalCustomer = (cid, checked) => {
    const idStr = String(cid);
    if (state.promoModalCustAlreadyIds.has(idStr)) return;
    if (checked) state.promoModalCustSelectedIds.add(idStr);
    else state.promoModalCustSelectedIds.delete(idStr);
    renderPromoModalCustomerList();
  };

  window.toggleSelectPagePromoModalCustomers = (checked) => {
    const filtered = getFilteredPromoModalCustomers();
    const start = (state.promoModalCustPage - 1) * PROMO_MODAL_CUST_PAGE_SIZE;
    const pageItems = filtered.slice(start, start + PROMO_MODAL_CUST_PAGE_SIZE);
    pageItems.forEach((c) => {
      const cid = String(c.id);
      if (state.promoModalCustAlreadyIds.has(cid)) return;
      if (checked) state.promoModalCustSelectedIds.add(cid);
      else state.promoModalCustSelectedIds.delete(cid);
    });
    renderPromoModalCustomerList();
  };

  window.toggleSelectAllPromoModalCustomers = () => {
    const eligible = getFilteredPromoModalCustomers().filter(
      (c) => !state.promoModalCustAlreadyIds.has(String(c.id)),
    );
    const allSelected =
      eligible.length > 0 &&
      eligible.every((c) => state.promoModalCustSelectedIds.has(String(c.id)));
    eligible.forEach((c) => {
      const cid = String(c.id);
      if (allSelected) state.promoModalCustSelectedIds.delete(cid);
      else state.promoModalCustSelectedIds.add(cid);
    });
    renderPromoModalCustomerList();
  };

  window.changePromoModalCustPage = (delta) => {
    const filtered = getFilteredPromoModalCustomers();
    const totalPages = Math.max(
      1,
      Math.ceil(filtered.length / PROMO_MODAL_CUST_PAGE_SIZE),
    );
    state.promoModalCustPage = Math.max(
      1,
      Math.min(totalPages, state.promoModalCustPage + delta),
    );
    renderPromoModalCustomerList();
  };

  function renderPromoModalCustomerList() {
    const listBox = document.getElementById("promoModalCustomerList");
    const countEl = document.getElementById("promoModalCustSelectedCount");
    const pageCheck = document.getElementById("promoModalCustPageCheck");
    const ratioEl = document.getElementById("promoModalCustPageRatio");
    const pagerEl = document.getElementById("promoModalCustPager");
    if (countEl)
      countEl.textContent = String(state.promoModalCustSelectedIds.size);
    if (!listBox) return;

    const filtered = getFilteredPromoModalCustomers();
    const totalPages = Math.max(
      1,
      Math.ceil(filtered.length / PROMO_MODAL_CUST_PAGE_SIZE),
    );
    if (state.promoModalCustPage > totalPages)
      state.promoModalCustPage = totalPages;
    const start = (state.promoModalCustPage - 1) * PROMO_MODAL_CUST_PAGE_SIZE;
    const pageItems = filtered.slice(start, start + PROMO_MODAL_CUST_PAGE_SIZE);

    const eligibleOnPage = pageItems.filter(
      (c) => !state.promoModalCustAlreadyIds.has(String(c.id)),
    );
    const selectedOnPage = eligibleOnPage.filter((c) =>
      state.promoModalCustSelectedIds.has(String(c.id)),
    ).length;
    if (ratioEl)
      ratioEl.textContent = `${selectedOnPage}/${pageItems.length || 0}`;
    if (pageCheck) {
      pageCheck.checked =
        eligibleOnPage.length > 0 && selectedOnPage === eligibleOnPage.length;
    }

    if (!pageItems.length) {
      listBox.innerHTML =
        '<div style="padding:16px; text-align:center; font-size:12.5px; color:#6b7280;">Không tìm thấy khách hàng nào.</div>';
    } else {
      listBox.innerHTML = pageItems
        .map((c) => {
          const cid = String(c.id);
          const already = state.promoModalCustAlreadyIds.has(cid);
          const checked = state.promoModalCustSelectedIds.has(cid);
          return `
          <label class="promo-cust-row">
            <span class="promo-cust-row-left">
              <input type="checkbox" class="promo-checkbox" ${already ? "disabled checked" : checked ? "checked" : ""} onchange="togglePromoModalCustomer('${escPromoHtml(cid)}', this.checked)" />
              <span>
                <span class="promo-recipient-name">${escPromoHtml(c.name || c.email)}</span>
                <span class="promo-recipient-email">${escPromoHtml(c.email || "")}${c.phone ? " · " + escPromoHtml(c.phone) : ""}</span>
              </span>
            </span>
            ${already ? '<span class="promo-issue-badge">Đã nhận</span>' : ""}
          </label>
        `;
        })
        .join("");
    }

    if (pagerEl) {
      pagerEl.innerHTML = `
        <span>Trang ${state.promoModalCustPage}/${totalPages} (${filtered.length} khách hàng)</span>
        <span class="promo-cust-pager-btns">
          <button type="button" class="promo-cust-pager-btn" ${state.promoModalCustPage <= 1 ? "disabled" : ""} onclick="changePromoModalCustPage(-1)">Trước</button>
          <button type="button" class="promo-cust-pager-btn" ${state.promoModalCustPage >= totalPages ? "disabled" : ""} onclick="changePromoModalCustPage(1)">Sau</button>
        </span>
      `;
    }
  }

  window.initPromotionFormForCreate = () => {
    const form = document.getElementById("promotionForm");
    if (!form) return;
    form.reset();
    const titleEl = document.getElementById("promotionFormTitle");
    if (titleEl) titleEl.textContent = "Tạo chương trình khuyến mãi";
    const idInp = form.querySelector('[name="id"]');
    if (idInp) idInp.value = "";
    const today = new Date().toISOString().slice(0, 10);
    const nextQuarter = new Date(Date.now() + 90 * 86400000)
      .toISOString()
      .slice(0, 10);
    const beginInp = document.getElementById("promoBeginDateTime");
    const endInp = document.getElementById("promoEndDateTime");
    if (beginInp) beginInp.value = `${today}T00:00`;
    if (endInp) endInp.value = `${nextQuarter}T23:59`;

    const usageNote = document.getElementById("promoProductUsageNote");
    if (usageNote)
      usageNote.textContent =
        "Đã dùng 0 lượt. Một lượt là một đơn có áp dụng ưu đãi này.";

    state.promoPickedProductIds = new Set();
    state.promoPickedVariantIds = new Set();
    state.promoPickerFilter = "";
    const pickerSearch = document.getElementById("promoProductPickerSearch");
    if (pickerSearch) pickerSearch.value = "";

    state.promoModalCustSelectedIds = new Set();
    state.promoModalCustAlreadyIds = new Set();
    state.promoModalCustSearch = "";
    state.promoModalCustPage = 1;
    const custSearch = document.getElementById("promoModalCustomerSearch");
    if (custSearch) custSearch.value = "";

    const activeSub = state.currentPromoType || "all";
    const cbProd = document.getElementById("promoEnableProduct");
    const cbInv = document.getElementById("promoEnableInvoice");
    const cbVouch = document.getElementById("promoEnableVoucher");
    if (cbProd)
      cbProd.checked = activeSub === "product" || activeSub === "combo";
    if (cbInv) cbInv.checked = activeSub === "invoice" || activeSub === "combo";
    if (cbVouch)
      cbVouch.checked = activeSub === "voucher" || activeSub === "all";

    const scopeSel = document.getElementById("promoScopeSelect");
    if (scopeSel) scopeSel.value = "products";
    handlePromoScopeChange("products");

    const tiersList = document.getElementById("promoInvoiceTiersList");
    if (tiersList) {
      tiersList.innerHTML = "";
      addPromoInvoiceTierRow({
        minTotalPrice: 0,
        maxTotalPrice: "",
        discountType: "percent",
        discountValue: 10,
        maxDiscount: "",
        usageLimit: "",
        timesUsed: 0,
      });
    }

    handlePromoDiscountTypeUI("product");
    handlePromoDiscountTypeUI("voucher");
    togglePromoRuleSection("product");
    togglePromoRuleSection("invoice");
    togglePromoRuleSection("voucher");
    renderPromoProductChecklist("");
    ensureCustomersForPromoModal();
  };

  // Giữ alias tương thích cũ
  window.handlePromoTypeChange = () => {};

  async function loadPromotions(keyword = "") {
    try {
      const [data, products] = await Promise.all([
        api("/promotions"),
        api("/products").catch(() => []),
      ]);
      state.promotions = Array.isArray(data) ? data : [];
      if (Array.isArray(products) && products.length) setProducts(products);
      renderPromoProductChecklist(state.promoPickerFilter || "");
      renderPromotionsTable(
        keyword || document.getElementById("promotionSearch")?.value || "",
      );
    } catch (err) {
      toast("Lỗi tải khuyến mãi: " + err.message, "error");
    }
  }

  function updatePromoBulkBar() {
    const bar = document.getElementById("promoBulkBar");
    const countEl = document.getElementById("promoSelectedCount");
    const count = state.promoSelectedIds.size;
    if (bar) bar.hidden = count === 0;
    if (countEl) countEl.textContent = `Đã chọn ${count}`;
  }

  window.togglePromoSelectOne = (id, checked) => {
    const idNum = Number(id);
    if (checked) state.promoSelectedIds.add(idNum);
    else state.promoSelectedIds.delete(idNum);
    updatePromoBulkBar();
  };

  window.togglePromoSelectAll = (checked) => {
    const boxes = document.querySelectorAll(
      "#promotionsTable .promo-row-checkbox",
    );
    boxes.forEach((cb) => {
      cb.checked = checked;
      const idNum = Number(cb.value);
      if (checked) state.promoSelectedIds.add(idNum);
      else state.promoSelectedIds.delete(idNum);
    });
    updatePromoBulkBar();
  };

  window.filterPromotionStatus = (status) => {
    state.promoStatusFromKpi = true;
    state.currentPromoStatus = status || "all";
    const sel = document.getElementById("promotionStatusFilter");
    if (
      sel &&
      ["all", "active", "upcoming", "expired", "paused"].includes(
        state.currentPromoStatus,
      )
    ) {
      sel.value = state.currentPromoStatus;
    }
    document
      .querySelectorAll("#promoKpiStrip .promo-kpi-card")
      .forEach((card) => {
        const k = card.getAttribute("data-kpi-status");
        card.classList.toggle("is-active", k === state.currentPromoStatus);
      });
    renderPromotionsTable(
      document.getElementById("promotionSearch")?.value || "",
    );
  };

  window.clearPromoSelection = () => {
    state.promoSelectedIds.clear();
    document
      .querySelectorAll("#promotionsTable .promo-checkbox")
      .forEach((cb) => {
        cb.checked = false;
      });
    updatePromoBulkBar();
  };

  window.bulkDeletePromotions = async () => {
    const ids = Array.from(state.promoSelectedIds);
    if (!ids.length) return;
    if (
      !confirm(
        `Bạn có chắc muốn xóa ${ids.length} chương trình khuyến mãi đã chọn?`,
      )
    )
      return;
    try {
      const results = await Promise.all(
        ids.map((id) => api(`/promotions/${id}`, { method: "DELETE" })),
      );
      const hard = results.filter((r) => r && !r.softDeleted).length;
      const paused = ids.length - hard;
      ids.forEach((id) => {
        if (state.promoPinnedId === id) state.promoPinnedId = null;
        if (state.promoPreviewId === id) state.promoPreviewId = null;
      });
      state.promoSelectedIds.clear();
      updatePromoBulkBar();
      toast(
        paused > 0
          ? `Đã xóa ${hard}, ngưng ${paused} (đã có đơn dùng).`
          : `Đã xóa ${hard} chương trình!`,
      );
      loadPromotions();
    } catch (err) {
      toast("Lỗi xóa hàng loạt: " + err.message, "error");
    }
  };

  window.copyPromoCode = async (code) => {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(String(code));
      toast(`Đã sao chép mã "${code}"`);
    } catch {
      toast(`Mã chương trình: ${code}`);
    }
  };

  window.bulkTogglePromotions = async (enable) => {
    const ids = Array.from(state.promoSelectedIds);
    if (!ids.length) return;
    try {
      await Promise.all(
        ids.map((id) =>
          api(`/promotions/${id}`, {
            method: "PUT",
            body: {
              isActive: enable,
              status: enable ? "Hoạt động" : "Đã ngưng",
            },
          }),
        ),
      );
      state.promoSelectedIds.clear();
      updatePromoBulkBar();
      toast(
        `Đã ${enable ? "kích hoạt" : "ngưng áp dụng"} ${ids.length} chương trình!`,
      );
      loadPromotions();
    } catch (err) {
      toast("Lỗi cập nhật hàng loạt: " + err.message, "error");
    }
  };

  function getPromoUniqueTypes(p) {
    const raw =
      Array.isArray(p?.applyTypes) && p.applyTypes.length
        ? p.applyTypes
        : [p?.type || "voucher"];
    return [...new Set(raw.filter(Boolean))];
  }

  function matchesPromoTypeFilter(p, typeFilter = "all") {
    if (!typeFilter || typeFilter === "all") return true;
    const types = getPromoUniqueTypes(p);
    // Mục "Tổng hợp" chứa các chương trình kết hợp từ 2 phân loại trở lên.
    if (typeFilter === "combo") return types.length > 1;
    // Các mục riêng (Giảm sản phẩm / Giảm hóa đơn / Voucher) chỉ chứa chương trình có đúng 1 phân loại tương ứng.
    return types.length === 1 && types[0] === typeFilter;
  }

  function getFilteredPromotions(keyword = "") {
    const filter = String(keyword || "")
      .trim()
      .toLowerCase();
    const typeFilter = state.currentPromoType || "all";
    const statusFilter = state.currentPromoStatus || "all";

    return (state.promotions || []).filter((p) => {
      const matchText =
        !filter ||
        String(p.name || "")
          .toLowerCase()
          .includes(filter) ||
        String(p.code || "")
          .toLowerCase()
          .includes(filter) ||
        String(p.productName || "")
          .toLowerCase()
          .includes(filter);
      const matchType = matchesPromoTypeFilter(p, typeFilter);
      const matchStatus =
        statusFilter === "all" ||
        p.scheduleStatus === statusFilter ||
        (state.promoStatusFromKpi &&
          statusFilter === "paused" &&
          p.scheduleStatus === "expired");
      return matchText && matchType && matchStatus;
    });
  }

  function renderPromotionsTable(keyword = "") {
    const table = document.getElementById("promotionsTable");
    if (!table) return;

    const allPromos = state.promotions || [];
    const countByType = (t) =>
      allPromos.filter((p) => matchesPromoTypeFilter(p, t)).length;

    const elAll = document.getElementById("countPromoAll");
    const elProd = document.getElementById("countPromoProduct");
    const elInv = document.getElementById("countPromoInvoice");
    const elVouch = document.getElementById("countPromoVoucher");
    const prodCount = countByType("product");
    const invCount = countByType("invoice");
    const vouchCount = countByType("voucher");
    const comboCount = countByType("combo");
    if (elAll) elAll.textContent = allPromos.length;
    if (elProd) elProd.textContent = prodCount;
    if (elInv) elInv.textContent = invCount;
    if (elVouch) elVouch.textContent = vouchCount;

    const navProd = document.getElementById("navCountPromoProduct");
    const navInv = document.getElementById("navCountPromoInvoice");
    const navVouch = document.getElementById("navCountPromoVoucher");
    const navCombo = document.getElementById("navCountPromoCombo");
    if (navProd) navProd.textContent = prodCount;
    if (navInv) navInv.textContent = invCount;
    if (navVouch) navVouch.textContent = vouchCount;
    if (navCombo) navCombo.textContent = comboCount;

    // 4 thẻ KPI tính theo phân loại đang xem (Tất cả / Sản phẩm / Hóa đơn / Voucher)
    const activeType = state.currentPromoType || "all";
    const scopedPromos = allPromos.filter((p) =>
      matchesPromoTypeFilter(p, activeType),
    );

    const kpiTotal = document.getElementById("promoKpiTotal");
    const kpiActive = document.getElementById("promoKpiActive");
    const kpiUpcoming = document.getElementById("promoKpiUpcoming");
    const kpiStopped = document.getElementById("promoKpiStopped");
    if (kpiTotal) kpiTotal.textContent = scopedPromos.length;
    if (kpiActive)
      kpiActive.textContent = scopedPromos.filter(
        (p) => p.scheduleStatus === "active",
      ).length;
    if (kpiUpcoming)
      kpiUpcoming.textContent = scopedPromos.filter(
        (p) => p.scheduleStatus === "upcoming",
      ).length;
    if (kpiStopped)
      kpiStopped.textContent = scopedPromos.filter(
        (p) => p.scheduleStatus === "paused" || p.scheduleStatus === "expired",
      ).length;

    const rows = getFilteredPromotions(keyword);
    const hintEl = document.getElementById("promoSummaryHint");
    if (hintEl) {
      hintEl.textContent = `${rows.length} chương trình`;
    }

    if (rows.length === 0) {
      removePaginationBar("promotionsTable");
      table.innerHTML =
        '<div class="admin-empty" style="margin:24px 18px;">Không tìm thấy chương trình khuyến mãi nào phù hợp.</div>';
      renderPromotionDetailPanel(null);
      return;
    }

    const pageRows = paginateList(
      "promotionsTable",
      rows,
      "chương trình",
      () =>
        renderPromotionsTable(
          document.getElementById("promotionSearch")?.value || "",
        ),
      `${state.currentPromoType}::${state.currentPromoStatus}::${String(keyword || "").toLowerCase()}`,
    );

    // Tự ghim dòng đầu tiên khi mới vào nếu chưa có mục nào được xem/ghim
    const pageIds = new Set(pageRows.map((r) => r.id));
    if (state.promoPinnedId && !pageIds.has(state.promoPinnedId)) {
      state.promoPinnedId = null;
    }
    if (!state.promoPinnedId && !state.promoPreviewId && pageRows.length > 0) {
      state.promoPinnedId = pageRows[0].id;
      state.promoPreviewId = pageRows[0].id;
    } else if (state.promoPinnedId) {
      state.promoPreviewId = state.promoPinnedId;
    }

    const allCheckedOnPage =
      pageRows.length > 0 &&
      pageRows.every((r) => state.promoSelectedIds.has(Number(r.id)));

    const pillLabels = {
      product: { label: "Sản phẩm", cls: "pill-product" },
      invoice: { label: "Hóa đơn", cls: "pill-invoice" },
      voucher: { label: "Voucher", cls: "pill-voucher" },
    };

    const thirdColHead =
      activeType === "all" || activeType === "combo"
        ? "Phân loại"
        : "Mức ưu đãi";

    const headHtml = `
      <div class="promo-grid-row promo-head-row">
        <div>
          <input type="checkbox" class="promo-checkbox" ${allCheckedOnPage ? "checked" : ""} onchange="togglePromoSelectAll(this.checked)" aria-label="Chọn tất cả" />
        </div>
        <div>Chương trình</div>
        <div>${thirdColHead}</div>
        <div>Hiệu lực</div>
        <div>Trạng thái</div>
        <div>Thao tác</div>
      </div>
    `;

    const buildOfferSummaryCell = (item) => {
      if (activeType === "product" && item.productRule) {
        const pr = item.productRule;
        const val = formatPromoDiscountVal(
          pr.discountType,
          pr.discountValue ?? pr.discountPercentage,
        );
        const prods = Array.isArray(pr.products) ? pr.products : [];
        const count = prods.length;
        let scopeSub = item.productName || "Sản phẩm chỉ định";
        if (count === 1) {
          const single = prods[0];
          scopeSub = single?.sizeSummary
            ? `1 SP · ${single.sizeSummary}`
            : "1 sản phẩm";
        } else if (count > 1) {
          const varCount = Array.isArray(pr.variantIds)
            ? pr.variantIds.length
            : count;
          scopeSub = `${count} sản phẩm · ${varCount} phiên bản`;
        }
        return `
          <div class="promo-offer-cell">
            <span class="promo-offer-main is-product">Giảm ${val}</span>
            <span class="promo-offer-sub" title="${escPromoHtml(scopeSub)}">${escPromoHtml(scopeSub)}</span>
          </div>
        `;
      }
      if (
        activeType === "invoice" &&
        Array.isArray(item.invoiceTiers) &&
        item.invoiceTiers.length
      ) {
        const tiers = item.invoiceTiers;
        const best = tiers[tiers.length - 1];
        const bestVal = formatPromoDiscountVal(
          best.discountType,
          best.discountValue ?? best.discountPercentage,
        );
        const firstMin = formatMoney(tiers[0].minTotalPrice || 0);
        return `
          <div class="promo-offer-cell">
            <span class="promo-offer-main is-invoice">${tiers.length} bậc · đến ${bestVal}</span>
            <span class="promo-offer-sub">Từ ${firstMin}</span>
          </div>
        `;
      }
      if (activeType === "voucher" && item.voucherRule) {
        const vr = item.voucherRule;
        const val = formatPromoDiscountVal(
          vr.discountType,
          vr.discountValue ?? vr.discountPercentage,
        );
        const sub =
          vr.issuedCount > 0
            ? `Đã phát ${vr.issuedCount} · Dùng ${vr.usedCount || 0}`
            : vr.minOrderAmount > 0
              ? `Đơn từ ${formatMoney(vr.minOrderAmount)}`
              : "Mã công khai";
        return `
          <div class="promo-offer-cell">
            <span class="promo-offer-main is-voucher">Giảm ${val}</span>
            <span class="promo-offer-sub">${escPromoHtml(sub)}</span>
          </div>
        `;
      }
      const types = getPromoUniqueTypes(item);
      return `<div class="promo-types-inline">${types
        .map((t) => {
          const info = pillLabels[t] || pillLabels.voucher;
          return `<span class="promo-type-pill ${info.cls}">${info.label}</span>`;
        })
        .join("")}</div>`;
    };

    const formatPromoDateCompact = (dateStr, isEnd = false) => {
      if (!dateStr) return isEnd ? "Không giới hạn" : "--";
      const s = String(dateStr).trim().slice(0, 10);
      const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (!m) return formatDate(dateStr);
      return `${m[3]}/${m[2]}/${m[1].slice(2)}`;
    };

    const statusBadgeMeta = {
      active: { label: "Đang diễn ra", cls: "is-active" },
      upcoming: { label: "Sắp diễn ra", cls: "is-upcoming" },
      expired: { label: "Hết hạn", cls: "is-expired" },
      paused: { label: "Đã ngưng", cls: "is-paused" },
    };

    const rowsHtml = pageRows
      .map((item) => {
        const isEnabled =
          item.isEnabled !== undefined
            ? Boolean(item.isEnabled)
            : Boolean(item.isActive);
        const schStatus =
          item.scheduleStatus || (isEnabled ? "active" : "paused");
        const stInfo = statusBadgeMeta[schStatus] || {
          label:
            item.scheduleLabel || (isEnabled ? "Đang diễn ra" : "Đã ngưng"),
          cls: isEnabled ? "is-active" : "is-paused",
        };
        const isPinned = state.promoPinnedId === item.id;
        const isPreviewed =
          !state.promoPinnedId && state.promoPreviewId === item.id;
        const isChecked = state.promoSelectedIds.has(Number(item.id));
        const startCompact = formatPromoDateCompact(
          item.beginDateTime || item.beginDate,
          false,
        );
        const endCompact = formatPromoDateCompact(
          item.endDateTime || item.endDate,
          true,
        );
        const fullTimeTip = `${formatPromoShortDate(item.beginDateTime || item.beginDate, false)} → ${formatPromoShortDate(item.endDateTime || item.endDate, true)}`;

        return `
        <div class="promo-grid-row promo-data-row ${isPinned ? "is-pinned" : ""} ${isPreviewed ? "is-previewed" : ""}"
             id="promo-row-${item.id}"
             onmouseenter="previewPromotionRow(${item.id})"
             onclick="selectPromotionRow(${item.id})">
          <div onclick="event.stopPropagation()">
            <input type="checkbox" class="promo-checkbox promo-row-checkbox" value="${item.id}" ${isChecked ? "checked" : ""} onchange="togglePromoSelectOne(${item.id}, this.checked)" aria-label="Chọn ${escPromoHtml(item.name)}" />
          </div>
          <div class="promo-name-cell">
            <span class="promo-name-title">${escPromoHtml(item.name)}</span>
            <span class="promo-name-code">${escPromoHtml(item.code || `KM${item.id}`)}</span>
          </div>
          ${buildOfferSummaryCell(item)}
          <div class="promo-time-cell" title="${escPromoHtml(fullTimeTip)}">
            <span class="promo-date-range">${escPromoHtml(startCompact)} <span class="promo-date-sep">–</span> ${escPromoHtml(endCompact)}</span>
          </div>
          <div>
            <span class="promo-status-badge ${stInfo.cls}">
              <i class="promo-status-dot"></i>${escPromoHtml(stInfo.label)}
            </span>
          </div>
          <div class="promo-row-actions" onclick="event.stopPropagation()">
            <button type="button" class="promo-icon-btn" title="Chỉnh sửa chương trình" onclick="editPromotion(${item.id})">${PROMO_ICONS.edit}</button>
            <button type="button" class="promo-icon-btn ${isEnabled ? "" : "is-success"}" title="${isEnabled ? "Tạm ngưng chương trình" : "Kích hoạt chương trình"}" onclick="togglePromotion(${item.id})">
              ${isEnabled ? PROMO_ICONS.pause : PROMO_ICONS.play}
            </button>
            <button type="button" class="promo-icon-btn is-danger" title="Xóa chương trình" onclick="deletePromotion(${item.id})">${PROMO_ICONS.trash}</button>
          </div>
        </div>
      `;
      })
      .join("");

    table.innerHTML = headHtml + rowsHtml;
    updatePromoBulkBar();
    renderPromotionDetailPanel(state.promoPinnedId || state.promoPreviewId);
  }

  function syncPromoRowHighlight() {
    document
      .querySelectorAll("#promotionsTable .promo-data-row")
      .forEach((row) => {
        row.classList.remove("is-pinned", "is-previewed");
      });
    if (state.promoPinnedId) {
      const r = document.getElementById(`promo-row-${state.promoPinnedId}`);
      if (r) r.classList.add("is-pinned");
    } else if (state.promoPreviewId) {
      const r = document.getElementById(`promo-row-${state.promoPreviewId}`);
      if (r) r.classList.add("is-previewed");
    }
  }

  window.previewPromotionRow = (id) => {
    if (state.promoPinnedId) return; // Đã ghim thì di chuột không đổi chương trình
    if (state.promoPreviewId === id) return;
    state.promoPreviewId = id;
    syncPromoRowHighlight();
    renderPromotionDetailPanel(id);
  };

  window.selectPromotionRow = (id) => {
    state.promoPinnedId = id;
    state.promoPreviewId = id;
    syncPromoRowHighlight();
    renderPromotionDetailPanel(id);
  };

  window.togglePromoPin = (id) => {
    if (state.promoPinnedId === id) {
      state.promoPinnedId = null;
      state.promoPreviewId = id;
    } else {
      state.promoPinnedId = id;
      state.promoPreviewId = id;
    }
    syncPromoRowHighlight();
    renderPromotionDetailPanel(id);
  };

  window.closePromoDetail = () => {
    state.promoPinnedId = null;
    state.promoPreviewId = null;
    syncPromoRowHighlight();
    renderPromotionDetailPanel(null);
  };

  window.renderPromotionDetailPanel = (id) => {
    const panel = document.getElementById("promotionDetailPanel");
    if (!panel) return;
    const promo = id ? (state.promotions || []).find((p) => p.id === id) : null;
    if (!promo) {
      panel.innerHTML = `
        <div class="promo-detail-empty">
          <div class="promo-detail-empty-icon">${PROMO_ICONS.voucher}</div>
          <h4>Chi tiết chương trình</h4>
          <p>Di chuột qua một dòng bên trái để xem nhanh hoặc nhấp chuột để ghim cố định.</p>
        </div>
      `;
      return;
    }

    const isPinned = state.promoPinnedId === promo.id;
    const pinSubtext = isPinned
      ? "Đã ghim · Di chuột không đổi chương trình"
      : "Xem nhanh · Nhấp vào dòng để ghim";

    // 1. Khối Ưu đãi sản phẩm
    let productSectionHtml = "";
    if (promo.productRule) {
      const pr = promo.productRule;
      const limitText = pr.usageLimit
        ? `${pr.timesUsed || 0}/${pr.usageLimit} lượt`
        : `${pr.timesUsed || 0}/không giới hạn lượt`;
      const itemsHtml =
        (pr.products || []).length > 0
          ? pr.products
              .map((prod) => {
                const appliedVars = Array.isArray(prod.appliedVariants)
                  ? prod.appliedVariants
                  : [];
                const totalVars = Number(
                  prod.totalVariantsCount || appliedVars.length || 1,
                );
                let sizeBadgeHtml = "";
                if (totalVars > 1) {
                  const labels = appliedVars.map((v) => v.label).join(", ");
                  sizeBadgeHtml = prod.allVariantsApplied
                    ? `<span class="promo-size-scope-badge is-all">✓ Tất cả size (${escPromoHtml(labels)})</span>`
                    : `<span class="promo-size-scope-badge is-partial">⚠ Chỉ áp dụng: ${escPromoHtml(labels)} (${appliedVars.length}/${totalVars} size)</span>`;
                } else if (prod.sizeSummary) {
                  sizeBadgeHtml = `<span class="promo-size-scope-badge is-single">${escPromoHtml(prod.sizeSummary)}</span>`;
                }

                const priceBlockHtml =
                  appliedVars.length > 1
                    ? `<div class="promo-variant-price-list">${appliedVars
                        .map(
                          (v) => `
                        <div class="promo-product-prices">
                          <span class="promo-variant-tag">${escPromoHtml(v.label)}</span>
                          <span class="promo-price-old">${formatMoney(v.originalPrice)}</span>
                          <span class="promo-price-new">${formatMoney(v.discountedPrice)}</span>
                          <span class="promo-save-pill">-${v.discountPercentage ?? pr.discountPercentage}%</span>
                        </div>`,
                        )
                        .join("")}</div>`
                    : `<div class="promo-product-prices">
                        <span class="promo-price-old">${formatMoney(prod.originalPrice)}</span>
                        <span class="promo-price-new">${formatMoney(prod.discountedPrice)}</span>
                        <span class="promo-save-pill">-${prod.discountPercentage ?? pr.discountPercentage}%</span>
                      </div>`;

                return `
            <div class="promo-product-preview-item">
              <img class="promo-product-thumb" src="${escPromoHtml(resolvePromoImg(prod.imageUrl))}" alt="${escPromoHtml(prod.name)}" onerror="this.src='../shared/images/product-item1.jpg'" />
              <div class="promo-product-preview-info">
                <span class="promo-product-preview-name" title="${escPromoHtml(prod.name)}">${escPromoHtml(prod.name)}</span>
                ${sizeBadgeHtml}
                ${priceBlockHtml}
              </div>
            </div>
          `;
              })
              .join("")
          : `<div class="promo-box-meta">Áp dụng cho: <strong>${escPromoHtml(promo.productName || "Sản phẩm chỉ định")}</strong></div>`;

      const prodHeadline = `Giảm ${formatPromoDiscountVal(pr.discountType, pr.discountValue ?? pr.discountPercentage)}${pr.discountType !== "fixed" && pr.maxDiscount ? ` (tối đa ${formatMoney(pr.maxDiscount)})` : ""}`;

      productSectionHtml = `
        <div class="promo-detail-box">
          <div class="promo-detail-box-head">
            <span class="promo-detail-box-title is-product">${PROMO_ICONS.cube} Ưu đãi sản phẩm</span>
          </div>
          <div>
            <div class="promo-box-highlight">${prodHeadline}</div>
            <div class="promo-box-meta">Đã dùng ${limitText}</div>
            <div class="promo-box-meta">Giá dự kiến theo cấu hình của chương trình.</div>
          </div>
          <div class="promo-product-preview-list">${itemsHtml}</div>
        </div>
      `;
    }

    // 2. Khối Các bậc hóa đơn
    let invoiceSectionHtml = "";
    if (Array.isArray(promo.invoiceTiers) && promo.invoiceTiers.length > 0) {
      const tiersRowsHtml = promo.invoiceTiers
        .map((t) => {
          const rangeSub =
            t.maxTotalPrice != null && Number(t.maxTotalPrice) > 0
              ? `đến dưới ${formatMoney(t.maxTotalPrice)}`
              : t.conditionType === "exact"
                ? "đúng mức"
                : "trở lên";
          const discText = formatPromoDiscountVal(
            t.discountType,
            t.discountValue ?? t.discountPercentage,
          );
          const maxCap =
            t.discountType !== "fixed" && t.maxDiscount
              ? `<br><span style="font-weight:500; color:#6b7280; font-size:11px;">Tối đa ${formatMoney(t.maxDiscount)}</span>`
              : "";
          return `
          <tr>
            <td>${formatMoney(t.minTotalPrice)}<br><span style="font-weight:500; color:#6b7280; font-size:11.5px;">${rangeSub}</span></td>
            <td>${discText}${maxCap}</td>
            <td>${t.timesUsed || 0}/${t.usageLimit || "∞"}</td>
          </tr>
        `;
        })
        .join("");

      invoiceSectionHtml = `
        <div class="promo-detail-box">
          <div class="promo-detail-box-head">
            <span class="promo-detail-box-title is-invoice">${PROMO_ICONS.invoice} Các bậc hóa đơn</span>
          </div>
          <div class="promo-box-meta">Tính trên tiền hàng sau giảm sản phẩm.</div>
          <table class="promo-tier-table">
            <thead>
              <tr>
                <th>Khoảng tiền</th>
                <th>Mức giảm</th>
                <th>Đã dùng</th>
              </tr>
            </thead>
            <tbody>${tiersRowsHtml}</tbody>
          </table>
        </div>
      `;
    }

    // 3. Khối Voucher khách hàng
    let voucherSectionHtml = "";
    if (promo.voucherRule) {
      const vr = promo.voucherRule;
      const recipients = Array.isArray(vr.recipients) ? vr.recipients : [];
      const recipientsHtml =
        recipients.length > 0
          ? `<div class="promo-recipient-list">${recipients
              .map(
                (r) => `
            <div class="promo-recipient-row">
              <div>
                <span class="promo-recipient-name">${escPromoHtml(r.name)}</span>
                <span class="promo-recipient-email">${escPromoHtml(r.email || "Khách hàng Jewels")}</span>
              </div>
              <span class="promo-recipient-status ${r.status === "used" ? "is-used" : "is-unused"}">
                ${r.status === "used" ? "Đã dùng" : "Chưa dùng"}
              </span>
            </div>
          `,
              )
              .join("")}</div>`
          : `<div class="promo-box-meta" style="padding-top:4px;">Chưa phát voucher riêng cho khách hàng nào. Nhấn <strong>Phát voucher</strong> để gán mã cho khách hàng.</div>`;

      const vouchHeadline = `Giảm ${formatPromoDiscountVal(vr.discountType, vr.discountValue ?? vr.discountPercentage)}${vr.discountType !== "fixed" && vr.maxDiscount ? ` (tối đa ${formatMoney(vr.maxDiscount)})` : ""}`;
      const minOrderTxt =
        Number(vr.minOrderAmount || 0) > 0
          ? `Tiền hàng sau giảm hóa đơn tối thiểu ${formatMoney(vr.minOrderAmount)} · `
          : "";

      voucherSectionHtml = `
        <div class="promo-detail-box">
          <div class="promo-detail-box-head">
            <span class="promo-detail-box-title is-voucher">${PROMO_ICONS.voucher} Voucher khách hàng</span>
            <button type="button" class="promo-issue-btn" onclick="openIssueVoucherModal(${promo.id})">Phát voucher</button>
          </div>
          <div>
            <div class="promo-box-highlight is-voucher">${vouchHeadline}</div>
            <div class="promo-box-meta">
              ${minOrderTxt}Mã: <strong>${escPromoHtml(vr.code || promo.code)}</strong> · Mỗi khách dùng ${vr.limitPerCus || 1} lần.
            </div>
          </div>
          <div class="promo-voucher-stats">
            <span class="promo-stat-chip is-issued">Đã phát: ${vr.issuedCount || 0}</span>
            <span class="promo-stat-chip is-used">Đã dùng: ${vr.usedCount || 0}</span>
          </div>
          ${recipientsHtml}
        </div>
      `;
    }

    panel.innerHTML = `
      <div class="promo-detail-header">
        <div>
          <h3>Chi tiết chương trình</h3>
          <p class="promo-detail-sub">${pinSubtext}</p>
        </div>
        <div class="promo-detail-controls">
          <button type="button" class="promo-pin-btn ${isPinned ? "is-pinned" : ""}" title="${isPinned ? "Bỏ ghim" : "Ghim chương trình"}" onclick="togglePromoPin(${promo.id})">
            ${PROMO_ICONS.pin}
          </button>
          <button type="button" class="promo-close-btn" title="Đóng chi tiết" onclick="closePromoDetail()">
            ${PROMO_ICONS.close}
          </button>
        </div>
      </div>

      <div class="promo-detail-body">
        <div>
          <div class="promo-detail-code-row">
            <div class="promo-detail-code-wrap">
              <span class="promo-detail-code">${escPromoHtml(promo.code || `KM${promo.id}`)}</span>
              <button type="button" class="promo-copy-code-btn" onclick="copyPromoCode('${escPromoHtml(promo.code || "")}')">Sao chép</button>
            </div>
            <span class="promo-enable-pill ${promo.isEnabled ? "is-on" : "is-off"}" style="padding:3px 9px;">
              ${promo.isEnabled ? "Đang kích hoạt" : "Đã ngưng"}
            </span>
          </div>
          <h4 class="promo-detail-name">${escPromoHtml(promo.name)}</h4>
          <p class="promo-detail-desc">${escPromoHtml(promo.description || "")}</p>
        </div>

        <div class="promo-time-box">
          <div>
            <span class="promo-time-box-label">Bắt đầu</span>
            <span class="promo-time-box-val">${formatPromoShortDate(promo.beginDateTime || promo.beginDate, false)}</span>
          </div>
          <div>
            <span class="promo-time-box-label">Kết thúc</span>
            <span class="promo-time-box-val">${formatPromoShortDate(promo.endDateTime || promo.endDate, true)}</span>
          </div>
        </div>

        ${(() => {
          const ordered = [
            { k: "product", html: productSectionHtml },
            { k: "invoice", html: invoiceSectionHtml },
            { k: "voucher", html: voucherSectionHtml },
          ];
          const cur = state.currentPromoType || "all";
          if (cur !== "all") {
            ordered.sort((a, b) => (a.k === cur ? -1 : b.k === cur ? 1 : 0));
          }
          return ordered.map((x) => x.html).join("");
        })()}
      </div>

      <div class="promo-detail-footer">
        <button type="button" class="promo-create-btn" onclick="editPromotion(${promo.id})">Chỉnh sửa chương trình</button>
        <button type="button" class="promo-detail-footer-secondary" onclick="togglePromotion(${promo.id})">
          ${promo.isEnabled ? "Tạm ngưng" : "Kích hoạt lại"}
        </button>
      </div>
    `;
  };

  window.editPromotion = (id) => {
    const item = (state.promotions || []).find((p) => p.id === id);
    if (!item) return;
    const form = document.getElementById("promotionForm");
    if (!form) return;

    form.reset();
    form.querySelector('[name="id"]').value = item.id;
    form.querySelector('[name="name"]').value = item.name || "";
    const codeInp = form.querySelector('[name="code"]');
    if (codeInp) codeInp.value = item.code || "";
    const descInp = form.querySelector('[name="description"]');
    if (descInp) descInp.value = item.customDescription || "";

    const beginDt = document.getElementById("promoBeginDateTime");
    const endDt = document.getElementById("promoEndDateTime");
    if (beginDt)
      beginDt.value =
        item.beginDateTime ||
        (item.beginDate ? `${String(item.beginDate).slice(0, 10)}T00:00` : "");
    if (endDt)
      endDt.value =
        item.endDateTime ||
        (item.endDate ? `${String(item.endDate).slice(0, 10)}T23:59` : "");

    const statusSel = form.querySelector('[name="status"]');
    if (statusSel) statusSel.value = item.isEnabled ? "Hoạt động" : "Đã ngưng";

    const types = Array.isArray(item.applyTypes)
      ? item.applyTypes
      : [item.type || "voucher"];
    const hasProd = types.includes("product") || Boolean(item.productRule);
    const hasInv =
      types.includes("invoice") ||
      (item.invoiceTiers && item.invoiceTiers.length > 0);
    const hasVouch = types.includes("voucher") || Boolean(item.voucherRule);

    const cbProd = document.getElementById("promoEnableProduct");
    const cbInv = document.getElementById("promoEnableInvoice");
    const cbVouch = document.getElementById("promoEnableVoucher");
    if (cbProd) cbProd.checked = hasProd;
    if (cbInv) cbInv.checked = hasInv;
    if (cbVouch) cbVouch.checked = hasVouch;

    // 1. Giảm giá sản phẩm (khôi phục chính xác từng size/variant đã áp dụng)
    const rawVarIds = Array.isArray(item.productRule?.variantIds)
      ? item.productRule.variantIds
          .map(Number)
          .filter((x) => Number.isFinite(x) && x > 0)
      : [];
    const rawProdIds = (
      item.productRule?.productIds ||
      item.productIds ||
      []
    ).map(Number);
    state.promoPickedProductIds = new Set(rawProdIds);
    if (rawVarIds.length > 0) {
      state.promoPickedVariantIds = new Set(rawVarIds);
    } else {
      const expanded = [];
      (state.products || []).forEach((p) => {
        if (state.promoPickedProductIds.has(Number(p.id))) {
          getProductActiveVariants(p).forEach((v) =>
            expanded.push(Number(v.variant_id)),
          );
        }
      });
      state.promoPickedVariantIds = new Set(expanded);
    }
    const prodTypeSel = document.getElementById("promoProductDiscountType");
    if (prodTypeSel)
      prodTypeSel.value = item.productRule?.discountType || "percent";
    const prodDiscInp = document.getElementById("promoProductDiscountInput");
    if (prodDiscInp)
      prodDiscInp.value =
        item.productRule?.discountValue ??
        item.productRule?.discountPercentage ??
        item.discount ??
        10;
    const prodMaxInp = document.getElementById("promoProductMaxDiscount");
    if (prodMaxInp)
      prodMaxInp.value =
        item.productRule?.maxDiscount != null
          ? item.productRule.maxDiscount
          : "";
    const prodLimInp = document.getElementById("promoProductUsageLimit");
    if (prodLimInp)
      prodLimInp.value =
        item.productRule?.usageLimit != null ? item.productRule.usageLimit : "";
    const usageNote = document.getElementById("promoProductUsageNote");
    if (usageNote)
      usageNote.textContent = `Đã dùng ${item.productRule?.timesUsed || 0} lượt. Một lượt là một đơn có áp dụng ưu đãi này.`;

    const scopeSel = document.getElementById("promoScopeSelect");
    if (scopeSel) scopeSel.value = "products";
    handlePromoScopeChange("products");
    if (item.categoryId) {
      const catSel = document.getElementById("promoCategorySelect");
      if (catSel) catSel.value = String(item.categoryId);
    }

    // 2. Các bậc hóa đơn
    const tiersList = document.getElementById("promoInvoiceTiersList");
    if (tiersList) {
      tiersList.innerHTML = "";
      if (item.invoiceTiers && item.invoiceTiers.length > 0) {
        item.invoiceTiers.forEach((t) => addPromoInvoiceTierRow(t));
      } else {
        addPromoInvoiceTierRow({
          minTotalPrice: item.minInvoiceAmount || 0,
          maxTotalPrice: "",
          discountType: "percent",
          discountValue: item.invoiceDiscount || 10,
          maxDiscount: "",
          usageLimit: "",
          timesUsed: 0,
        });
      }
    }

    // 3. Voucher khách hàng
    const vouchTypeSel = document.getElementById("promoVoucherDiscountType");
    if (vouchTypeSel)
      vouchTypeSel.value = item.voucherRule?.discountType || "percent";
    const vouchDiscInp = document.getElementById("promoVoucherDiscountInput");
    if (vouchDiscInp)
      vouchDiscInp.value =
        item.voucherRule?.discountValue ??
        item.voucherRule?.discountPercentage ??
        item.voucherDiscount ??
        10;
    const vouchMaxInp = document.getElementById("promoVoucherMaxDiscount");
    if (vouchMaxInp)
      vouchMaxInp.value =
        item.voucherRule?.maxDiscount != null
          ? item.voucherRule.maxDiscount
          : "";
    const vouchMinInp = document.getElementById("promoVoucherMinOrder");
    if (vouchMinInp) vouchMinInp.value = item.voucherRule?.minOrderAmount ?? 0;
    const usageInp = form.querySelector('[name="usageLimit"]');
    if (usageInp)
      usageInp.value = item.voucherRule?.usageLimit || item.usageLimit || 100;

    state.promoModalCustSelectedIds = new Set();
    state.promoModalCustAlreadyIds = new Set(
      (item.voucherRule?.recipients || []).map((r) => String(r.customerId)),
    );
    state.promoModalCustSearch = "";
    state.promoModalCustPage = 1;
    const custSearch = document.getElementById("promoModalCustomerSearch");
    if (custSearch) custSearch.value = "";

    handlePromoDiscountTypeUI("product");
    handlePromoDiscountTypeUI("voucher");
    togglePromoRuleSection("product");
    togglePromoRuleSection("invoice");
    togglePromoRuleSection("voucher");
    renderPromoProductChecklist("");
    ensureCustomersForPromoModal();

    document.getElementById("promotionFormTitle").textContent =
      "Cập nhật chương trình khuyến mãi";
    openFormModal("promotionsModal");
  };

  window.togglePromotion = async (id) => {
    const item = (state.promotions || []).find((p) => p.id === id);
    if (!item) return;
    const nextEnable = !(item.isEnabled !== undefined
      ? item.isEnabled
      : item.isActive);
    try {
      await api(`/promotions/${id}`, {
        method: "PUT",
        body: {
          isActive: nextEnable,
          status: nextEnable ? "Hoạt động" : "Đã ngưng",
        },
      });
      toast(
        `Đã ${nextEnable ? "kích hoạt" : "ngưng áp dụng"} chương trình "${item.name}"!`,
      );
      loadPromotions();
    } catch (err) {
      toast("Lỗi: " + err.message, "error");
    }
  };

  window.deletePromotion = async (id) => {
    const item = (state.promotions || []).find((p) => p.id === id);
    if (
      !confirm(`Bạn có chắc chắn muốn xóa chương trình "${item?.name || id}"?`)
    )
      return;
    try {
      const res = await api(`/promotions/${id}`, { method: "DELETE" });
      if (state.promoPinnedId === id) state.promoPinnedId = null;
      if (state.promoPreviewId === id) state.promoPreviewId = null;
      state.promoSelectedIds.delete(Number(id));
      toast(res?.message || "Đã xóa chương trình khuyến mãi!");
      loadPromotions();
    } catch (err) {
      toast("Lỗi: " + err.message, "error");
    }
  };

  // Modal Phát voucher cho khách hàng
  window.openIssueVoucherModal = async (promoId) => {
    const promo = (state.promotions || []).find((p) => p.id === promoId);
    if (!promo) return;
    state.issueSelectedCustomerIds = new Set();

    const idInp = document.getElementById("issueVoucherPromoId");
    const titleEl = document.getElementById("issueVoucherTitle");
    const sumEl = document.getElementById("issueVoucherSummary");
    const searchEl = document.getElementById("issueCustomerSearch");
    if (idInp) idInp.value = String(promoId);
    if (titleEl)
      titleEl.textContent = `Phát voucher · ${promo.code || promo.name}`;
    if (sumEl) {
      sumEl.innerHTML = `Chương trình <strong>${escPromoHtml(promo.name)}</strong> (mã <code>${escPromoHtml(promo.code)}</code>) · Giảm <strong>${promo.voucherRule?.discountPercentage || promo.discount}%</strong>.`;
    }
    if (searchEl) searchEl.value = "";

    openFormModal("issueVoucherModal");
    const listBox = document.getElementById("issueCustomerList");
    if (listBox)
      listBox.innerHTML =
        '<div style="padding:18px; text-align:center; font-size:13px; color:#6b7280;">Đang tải danh sách khách hàng...</div>';

    try {
      if (!state.customers || state.customers.length === 0) {
        const custs = await api("/customers");
        state.customers = Array.isArray(custs) ? custs : [];
      }
      renderIssueCustomerList("");
    } catch (err) {
      if (listBox)
        listBox.innerHTML = `<div style="padding:18px; text-align:center; font-size:13px; color:#dc2626;">Không tải được khách hàng: ${escPromoHtml(err.message)}</div>`;
    }
  };

  window.toggleIssueCustomer = (custId, checked) => {
    const idStr = String(custId);
    if (checked) state.issueSelectedCustomerIds.add(idStr);
    else state.issueSelectedCustomerIds.delete(idStr);
    const btn = document.getElementById("issueVoucherSubmitBtn");
    if (btn) {
      const n = state.issueSelectedCustomerIds.size;
      btn.textContent =
        n > 0 ? `Phát voucher (${n} khách hàng)` : "Phát voucher đã chọn";
    }
  };

  window.renderIssueCustomerList = (query = "") => {
    const listBox = document.getElementById("issueCustomerList");
    const promoId = Number(
      document.getElementById("issueVoucherPromoId")?.value || 0,
    );
    const promo = (state.promotions || []).find((p) => p.id === promoId);
    if (!listBox) return;

    const alreadySet = new Set(
      (promo?.voucherRule?.recipients || []).map((r) => String(r.customerId)),
    );
    const q = String(query || "")
      .trim()
      .toLowerCase();
    const customers = (state.customers || []).filter((c) => {
      if (!q) return true;
      return (
        String(c.name || "")
          .toLowerCase()
          .includes(q) ||
        String(c.email || "")
          .toLowerCase()
          .includes(q) ||
        String(c.phone || "")
          .toLowerCase()
          .includes(q)
      );
    });

    if (!customers.length) {
      listBox.innerHTML =
        '<div style="padding:18px; text-align:center; font-size:13px; color:#6b7280;">Không tìm thấy khách hàng nào.</div>';
      return;
    }

    listBox.innerHTML = customers
      .map((c) => {
        const cid = String(c.id);
        const isIssued = alreadySet.has(cid);
        const isChecked = state.issueSelectedCustomerIds.has(cid);
        return `
        <label class="promo-issue-row">
          <span class="promo-issue-row-left">
            <input type="checkbox" ${isIssued ? "disabled checked" : isChecked ? "checked" : ""} onchange="toggleIssueCustomer('${escPromoHtml(cid)}', this.checked)" />
            <span>
              <span class="promo-recipient-name">${escPromoHtml(c.name || c.email)}</span>
              <span class="promo-recipient-email">${escPromoHtml(c.email || "")}${c.phone ? " · " + escPromoHtml(c.phone) : ""}</span>
            </span>
          </span>
          ${isIssued ? '<span class="promo-issue-badge">Đã phát</span>' : ""}
        </label>
      `;
      })
      .join("");
  };

  const issueVoucherForm = document.getElementById("issueVoucherForm");
  if (issueVoucherForm) {
    issueVoucherForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const promoId = Number(
        document.getElementById("issueVoucherPromoId")?.value || 0,
      );
      const customerIds = Array.from(state.issueSelectedCustomerIds);
      if (!customerIds.length) {
        toast("Vui lòng chọn ít nhất 1 khách hàng để phát voucher.", "error");
        return;
      }
      try {
        const res = await api(`/promotions/${promoId}/issue-voucher`, {
          method: "POST",
          body: { customerIds },
        });
        toast(
          `Đã phát voucher cho ${res.addedCount || customerIds.length} khách hàng!`,
        );
        state.promoPinnedId = promoId;
        closeFormModal("issueVoucherModal");
        loadPromotions();
      } catch (err) {
        toast("Lỗi phát voucher: " + err.message, "error");
      }
    });
  }

  // 6. Promotion Form Submit Handler (Đa quy tắc: Sản phẩm + Hóa đơn + Voucher)
  const promotionForm = document.getElementById("promotionForm");
  if (promotionForm) {
    promotionForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(promotionForm);
      const id = fd.get("id");

      const hasProduct = Boolean(
        document.getElementById("promoEnableProduct")?.checked,
      );
      const hasInvoice = Boolean(
        document.getElementById("promoEnableInvoice")?.checked,
      );
      const hasVoucher = Boolean(
        document.getElementById("promoEnableVoucher")?.checked,
      );

      if (!hasProduct && !hasInvoice && !hasVoucher) {
        toast(
          "Vui lòng chọn ít nhất một loại áp dụng (Sản phẩm, Hóa đơn hoặc Voucher).",
          "error",
        );
        return;
      }

      const productScope = fd.get("productScope") || "products";
      syncPromoPickedSummary();
      const variantIds = Array.from(state.promoPickedVariantIds);
      const productIds = Array.from(state.promoPickedProductIds);
      if (
        hasProduct &&
        productScope === "products" &&
        variantIds.length === 0 &&
        productIds.length === 0
      ) {
        toast(
          "Vui lòng chọn ít nhất 1 sản phẩm / size áp dụng (hoặc chuyển sang Theo danh mục).",
          "error",
        );
        return;
      }

      const invoiceTiers = [];
      if (hasInvoice) {
        document
          .querySelectorAll("#promoInvoiceTiersList .promo-tier-card")
          .forEach((card) => {
            const minVal = Number(
              card.querySelector(".promo-tier-min")?.value || 0,
            );
            const maxRaw = card.querySelector(".promo-tier-max")?.value;
            const discType =
              card.querySelector(".promo-tier-type")?.value || "percent";
            const discVal = Number(
              card.querySelector(".promo-tier-val")?.value || 0,
            );
            const maxDiscRaw = card.querySelector(".promo-tier-maxdisc")?.value;
            const limitRaw = card.querySelector(".promo-tier-limit")?.value;
            if (discVal > 0 && minVal >= 0) {
              invoiceTiers.push({
                minTotalPrice: minVal,
                maxTotalPrice:
                  maxRaw !== "" && maxRaw != null ? Number(maxRaw) : null,
                discountType: discType,
                discountValue: discVal,
                discountPercentage: discVal,
                maxDiscount:
                  maxDiscRaw !== "" && maxDiscRaw != null
                    ? Number(maxDiscRaw)
                    : null,
                usageLimit:
                  limitRaw !== "" && limitRaw != null ? Number(limitRaw) : null,
                conditionType: "at_least",
              });
            }
          });
        if (invoiceTiers.length === 0) {
          toast(
            "Vui lòng nhập ít nhất 1 bậc hóa đơn hợp lệ (Từ và Mức giảm).",
            "error",
          );
          return;
        }
      }

      const beginDateTime = fd.get("beginDateTime") || "";
      const endDateTime = fd.get("endDateTime") || "";
      if (beginDateTime && endDateTime && endDateTime < beginDateTime) {
        toast("Thời gian kết thúc phải sau thời gian bắt đầu.", "error");
        return;
      }

      const body = {
        name: fd.get("name"),
        code: fd.get("code") || "",
        description: fd.get("description") || "",
        beginDateTime: beginDateTime || null,
        endDateTime: endDateTime || null,
        beginDate: beginDateTime ? beginDateTime.slice(0, 10) : null,
        endDate: endDateTime ? endDateTime.slice(0, 10) : null,
        status: fd.get("status") || "Hoạt động",
        isActive: (fd.get("status") || "Hoạt động") === "Hoạt động",
        hasProduct,
        hasInvoice,
        hasVoucher,
        productScope,
        variantIds: productScope === "products" ? variantIds : [],
        productIds: productScope === "products" ? productIds : [],
        categoryId:
          productScope === "category" && fd.get("categoryId")
            ? Number(fd.get("categoryId"))
            : null,
        productDiscountType: fd.get("productDiscountType") || "percent",
        productDiscount: hasProduct
          ? Number(fd.get("productDiscount") || 10)
          : null,
        productMaxDiscount: fd.get("productMaxDiscount") || null,
        productUsageLimit: fd.get("productUsageLimit") || null,
        invoiceTiers,
        minInvoiceAmount: invoiceTiers[0]?.minTotalPrice ?? null,
        invoiceDiscount: invoiceTiers[0]?.discountValue ?? null,
        voucherDiscountType: fd.get("voucherDiscountType") || "percent",
        voucherDiscount: hasVoucher
          ? Number(fd.get("voucherDiscount") || 10)
          : null,
        voucherMaxDiscount: fd.get("voucherMaxDiscount") || null,
        voucherMinOrderAmount:
          fd.get("voucherMinOrderAmount") !== ""
            ? Number(fd.get("voucherMinOrderAmount") || 0)
            : 0,
        usageLimit: fd.get("usageLimit") ? Number(fd.get("usageLimit")) : 100,
        limitPerCus: 1,
        voucherCustomerIds: hasVoucher
          ? Array.from(state.promoModalCustSelectedIds)
          : [],
      };

      try {
        if (id) {
          await api(`/promotions/${id}`, { method: "PUT", body });
          toast("Đã cập nhật chương trình khuyến mãi!");
          state.promoPinnedId = Number(id);
        } else {
          const created = await api("/promotions", { method: "POST", body });
          toast("Đã tạo chương trình khuyến mãi mới!");
          if (created?.id) state.promoPinnedId = Number(created.id);
        }
        closeFormModal("promotionsModal");
        loadPromotions();
      } catch (err) {
        toast("Lỗi: " + err.message, "error");
      }
    });
  }

  // ---------- 7. QUẢN LÝ ĐƠN ĐẶT HÀNG ----------
  async function loadOrders(keyword = "") {
    try {
      const data = await api("/orders");
      state.orders = data;
      renderOrdersTable(keyword);
    } catch (err) {
      toast("Lỗi tải đơn hàng: " + err.message, "error");
    }
  }

  function renderOrdersTable(keyword = "") {
    const table = document.getElementById("ordersTable");
    if (!table) return;
    const filter = String(keyword || "").toLowerCase();
    const rows = state.orders.filter(
      (o) =>
        o.code.toLowerCase().includes(filter) ||
        o.customer.toLowerCase().includes(filter) ||
        o.phone.toLowerCase().includes(filter),
    );

    // Hiển thị đơn đặt "Hôm nay" ở đầu tiên, tiếp đến là thứ tự thời gian đặt từ mới nhất đến cũ nhất
    const now = new Date();
    const isTodayOrder = (d) => {
      if (!d) return false;
      const dt = new Date(d);
      if (isNaN(dt.getTime())) return false;
      return (
        dt.getDate() === now.getDate() &&
        dt.getMonth() === now.getMonth() &&
        dt.getFullYear() === now.getFullYear()
      );
    };
    rows.sort((a, b) => {
      const aToday = isTodayOrder(a.date);
      const bToday = isTodayOrder(b.date);
      if (aToday !== bToday) return aToday ? -1 : 1;
      const timeDiff = new Date(b.date || 0) - new Date(a.date || 0);
      if (timeDiff !== 0) return timeDiff;
      return Number(b.id || 0) - Number(a.id || 0);
    });

    if (rows.length === 0) {
      removePaginationBar("ordersTable");
      table.innerHTML =
        '<div class="admin-empty">Không tìm thấy đơn hàng nào</div>';
      return;
    }

    const pageRows = paginateList(
      "ordersTable",
      rows,
      "đơn hàng",
      () =>
        renderOrdersTable(document.getElementById("orderSearch")?.value || ""),
      filter,
    );

    const grid =
      "minmax(85px, 0.9fr) minmax(130px, 1.3fr) minmax(100px, 1fr) minmax(120px, 1.2fr) minmax(110px, 1.1fr) minmax(120px, 1.1fr) minmax(120px, 1.3fr)";
    table.innerHTML =
      buildRowHeader(
        [
          "Mã đơn",
          "Khách hàng",
          "Số điện thoại",
          "Ngày đặt",
          "Tổng tiền",
          "Trạng thái",
          "Thao tác",
        ],
        grid,
      ) +
      pageRows
        .map(
          (item) => `
        <div class="admin-row" style="grid-template-columns: ${grid};">
          <strong>${item.code}</strong>
          <span>${item.customer}</span>
          <span>${item.phone || "--"}</span>
          <div style="line-height:1.3;">${formatTableDateTime(item.date)}</div>
          <strong style="color:var(--admin-green);">${formatMoney(item.total)}</strong>
          <span>${renderStatusBadge(item.status)}</span>
          <div class="table-actions">
            ${
              item.canUpdate === false
                ? `<button type="button" class="mini-btn" disabled title="${item.isAdminOwned ? "Đơn hàng do Admin xuất hóa đơn" : "Đơn hàng đã do nhân viên khác xác nhận"}" style="opacity:0.45; cursor:not-allowed; pointer-events:none;">Cập nhật</button>`
                : `<button type="button" class="mini-btn" onclick="editOrderStatus(${item.id})">Cập nhật</button>`
            }
            <button type="button" class="mini-btn" onclick="viewOrderDetail(${item.id})">Chi tiết</button>
          </div>
        </div>
      `,
        )
        .join("");
  }

  // Finite State Machine (FSM) Configuration
  const ORDER_FSM = {
    steps: [
      { key: "pending", label: "Chờ duyệt", icon: "1" },
      { key: "processing", label: "Đã xác nhận", icon: "2" },
      { key: "shipped", label: "Đang giao", icon: "3" },
      { key: "delivered", label: "Đã giao", icon: "4" },
    ],
    transitions: {
      pending: [
        {
          value: "Đã xác nhận",
          label: "✅ Đã xác nhận (Xác thực thông tin & chuyển kho)",
          help: "⚡ Tác động: Chuyển đơn sang bộ phận kho để chuẩn bị, đóng gói và niêm phong trang sức.",
        },
        {
          value: "Đã hủy",
          label: "❌ Đã hủy (Hủy đơn & hoàn tồn kho)",
          help: "⚡ Tác động: Đơn hàng sẽ bị hủy. Số lượng sản phẩm sẽ tự động được hoàn trả vào kho hàng.",
        },
      ],
      processing: [
        {
          value: "Đang giao hàng",
          label: "🚚 Đang giao hàng (Xuất kho & bàn giao shipper)",
          help: "⚡ Tác động: Xuất kho thành công, hàng đã được bàn giao cho đơn vị vận chuyển.",
        },
        {
          value: "Đã hủy",
          label: "❌ Đã hủy (Hủy đơn & hoàn tồn kho)",
          help: "⚡ Tác động: Đơn hàng sẽ bị hủy. Số lượng sản phẩm sẽ tự động được hoàn trả vào kho hàng.",
        },
      ],
      shipped: [
        {
          value: "Đã giao thành công",
          label: "🎉 Đã giao thành công (Tự lập hóa đơn & chốt doanh thu)",
          help: "⚡ Tác động: Khách đã nhận hàng và thanh toán đủ. Hệ thống sẽ TỰ ĐỘNG LẬP HÓA ĐƠN bán lẻ và ghi nhận Doanh thu.",
        },
        {
          value: "Đã hoàn hàng",
          label: "↩️ Đã hoàn hàng (Khách từ chối nhận / bom hàng)",
          help: "⚡ Tác động: Giao hàng không thành công. Hàng hóa sẽ tự động được kiểm đếm và hoàn lại vào kho.",
        },
      ],
      shipping: [
        {
          value: "Đã giao thành công",
          label: "🎉 Đã giao thành công (Tự lập hóa đơn & chốt doanh thu)",
          help: "⚡ Tác động: Khách đã nhận hàng và thanh toán đủ. Hệ thống sẽ TỰ ĐỘNG LẬP HÓA ĐƠN bán lẻ và ghi nhận Doanh thu.",
        },
        {
          value: "Đã hoàn hàng",
          label: "↩️ Đã hoàn hàng (Khách từ chối nhận / bom hàng)",
          help: "⚡ Tác động: Giao hàng không thành công. Hàng hóa sẽ tự động được kiểm đếm và hoàn lại vào kho.",
        },
      ],
      delivered: [
        {
          value: "Đã hoàn hàng",
          label: "↩️ Đã hoàn hàng (Đổi trả sản phẩm sau khi nhận)",
          help: "⚡ Tác động: Tiếp nhận đổi trả / khiếu nại. Hàng hóa sẽ được hoàn trả lại vào kho.",
        },
      ],
      cancelled: [],
      returned: [],
    },
  };

  function normalizeOrderStatusKey(statusStr) {
    const s = String(statusStr || "").toLowerCase();
    if (s.includes("chờ") || s === "pending") return "pending";
    if (s.includes("xác nhận") || s === "processing") return "processing";
    if (s.includes("đang giao") || s.includes("giao hàng") || s === "shipped")
      return "shipped";
    if (s.includes("thành công") || s.includes("đã giao") || s === "delivered")
      return "delivered";
    if (s.includes("hủy") || s === "cancelled") return "cancelled";
    if (s.includes("hoàn") || s === "returned") return "returned";
    return "pending";
  }

  window.editOrderStatus = (id) => {
    const item = state.orders.find((o) => o.id === id);
    if (!item || item.canUpdate === false) return;

    const form = document.getElementById("orderForm");
    if (!form) return;

    form.querySelector('[name="id"]').value = item.id;
    document.getElementById("orderModalCode").textContent =
      item.code || `#${item.id}`;
    document.getElementById("orderModalCustomer").textContent =
      item.customer || "Khách hàng";
    document.getElementById("orderModalTotal").textContent = formatMoney(
      item.total,
    );
    document.getElementById("orderModalCurrentBadge").innerHTML =
      renderStatusBadge(item.status);

    const currentKey = normalizeOrderStatusKey(item.status);
    const allowed = ORDER_FSM.transitions[currentKey] || [];

    // Render Progress Tracker
    const trackerEl = document.getElementById("orderStatusTracker");
    if (trackerEl) {
      if (currentKey === "cancelled") {
        trackerEl.innerHTML = `
          <div style="width:100%; text-align:center; padding:6px; color:#b91c1c; font-weight:800; font-size:12.5px; background:#fef2f2; border-radius:6px;">
            ❌ ĐƠN HÀNG ĐÃ BỊ HỦY (ĐÃ HOÀN TỒN KHO)
          </div>
        `;
      } else if (currentKey === "returned") {
        trackerEl.innerHTML = `
          <div style="width:100%; text-align:center; padding:6px; color:#6b21a8; font-weight:800; font-size:12.5px; background:#f3e8ff; border-radius:6px;">
            ↩️ ĐƠN HÀNG ĐÃ HOÀN TRẢ (ĐÃ NHẬP LẠI KHO)
          </div>
        `;
      } else {
        const stepOrder = ["pending", "processing", "shipped", "delivered"];
        const currentIndex = stepOrder.indexOf(currentKey);
        trackerEl.innerHTML = ORDER_FSM.steps
          .map((st, idx) => {
            const isDone = idx < currentIndex;
            const isCurrent = idx === currentIndex;
            const bg = isCurrent ? "#047857" : isDone ? "#10b981" : "#e2e8f0";
            const color = isCurrent || isDone ? "#ffffff" : "#64748b";
            const fontWeight = isCurrent ? "800" : "600";
            const iconText = isDone ? "✓" : st.icon;
            return `
            <div style="display:flex; align-items:center; gap:6px; font-size:11.5px; flex:1; justify-content:center;">
              <span style="display:inline-flex; align-items:center; justify-content:center; width:20px; height:20px; border-radius:50%; background:${bg}; color:${color}; font-size:10px; font-weight:800;">${iconText}</span>
              <span style="color:${isCurrent ? "#047857" : isDone ? "#0f172a" : "#94a3b8"}; font-weight:${fontWeight};">${st.label}</span>
              ${idx < ORDER_FSM.steps.length - 1 ? '<span style="color:#cbd5e1; font-size:10px; margin-left:2px;">›</span>' : ""}
            </div>
          `;
          })
          .join("");
      }
    }

    // Render Action Area
    const actionArea = document.getElementById("orderStatusActionArea");
    const closedNotice = document.getElementById("orderClosedNotice");
    const selectEl = document.getElementById("orderStatusSelect");
    const helpEl = document.getElementById("orderStatusHelpText");
    const submitBtn = document.getElementById("orderSubmitBtn");

    if (allowed.length === 0) {
      if (actionArea) actionArea.style.display = "none";
      if (closedNotice) closedNotice.style.display = "block";
      if (submitBtn) submitBtn.style.display = "none";
    } else {
      if (actionArea) actionArea.style.display = "block";
      if (closedNotice) closedNotice.style.display = "none";
      if (submitBtn) submitBtn.style.display = "inline-flex";

      selectEl.innerHTML = allowed
        .map(
          (opt, i) => `
        <option value="${opt.value}" ${i === 0 ? "selected" : ""}>${opt.label}</option>
      `,
        )
        .join("");

      const updateHelp = () => {
        const selectedVal = selectEl.value;
        const matched = allowed.find((o) => o.value === selectedVal);
        if (matched && helpEl) {
          helpEl.textContent = matched.help;
        }
      };

      selectEl.onchange = updateHelp;
      updateHelp();
    }

    openFormModal("ordersModal");
  };

  window.viewOrderDetail = (id) => {
    const order = state.orders.find((o) => o.id === id);
    if (!order) return;
    const itemsSub =
      order.subtotal != null
        ? Number(order.subtotal)
        : (order.items || []).reduce(
            (s, it) => s + Number(it.subtotal || 0),
            0,
          );
    const disc = Number(order.discountAmount || 0);
    const taxable = Math.max(0, itemsSub - disc);
    const vat =
      order.vatAmount != null
        ? Number(order.vatAmount)
        : Math.round(taxable * 0.08);
    const ship = Number(order.shippingFee || 0);
    const total = taxable + vat + ship;

    showModal(
      `Chi tiết đơn hàng ${order.code}`,
      `
      <div style="font-size:13px; display:grid; gap:10px;">
        <div class="inv-customer-box" style="padding:12px 14px; background:#f8fafc; border:1px solid #e2e8f0; border-radius:8px; color:#0f172a;">
          <p style="margin:2px 0; color:#0f172a;"><strong style="color:#0f172a;">Người nhận:</strong> ${order.customer} - ${order.phone || "Không có SĐT"}</p>
          <p style="margin:2px 0; color:#0f172a;"><strong style="color:#0f172a;">Địa chỉ nhận:</strong> ${order.address || "Tại cửa hàng"}</p>
          <p style="margin:2px 0; color:#0f172a;"><strong style="color:#0f172a;">Ngày đặt:</strong> ${formatDateTime(order.date)}</p>
          <p style="margin:2px 0; display:flex; align-items:center; gap:6px; color:#0f172a;"><strong style="color:#0f172a;">Trạng thái:</strong> ${renderStatusBadge(order.status)}</p>
          <p style="margin:2px 0; color:#0f172a;"><strong style="color:#0f172a;">Nhân viên xuất hóa đơn:</strong> ${order.invoiceEmployeeName || "Chưa xuất hóa đơn"}</p>
        </div>

        <div>
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
            <h4 class="inv-items-heading" style="font-size:12.5px; font-weight:800; text-transform:uppercase; color:#334155; margin:0;">
              Danh sách sản phẩm (${(order.items || []).length} món)
            </h4>
            <span style="background:#eff6ff; color:#1d4ed8; border:1px solid #bfdbfe; font-weight:700; font-size:11.5px; padding:3px 9px; border-radius:12px;">
              Tổng: ${(order.items || []).reduce((acc, it) => acc + (Number(it.quantity) || 1), 0)} sản phẩm
            </span>
          </div>

          <div style="display:grid; gap:8px;">
            ${(order.items || [])
              .map((it) => {
                const subtotalNum =
                  it.subtotal || it.quantity * (it.unit_price || 0);
                return `
                <div class="inv-item-card" style="background:#ffffff; border:1px solid #e2e8f0; border-radius:8px; padding:10px 12px; box-shadow:0 1px 2px rgba(0,0,0,0.03);">
                  <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:8px; gap:10px;">
                    <strong class="inv-item-name" style="font-size:13.5px; color:#0f172a; line-height:1.4; flex:1;">${it.product_name || "Sản phẩm"}</strong>
                    <div style="text-align:right; flex-shrink:0;">
                      <span style="font-size:11px; color:#64748b; margin-right:4px;">Thành tiền:</span>
                      <strong style="font-size:15px; font-weight:800; color:#b45309; letter-spacing:0.2px;">${formatMoney(subtotalNum)}</strong>
                    </div>
                  </div>
                  <div class="inv-item-meta-pill" style="display:flex; justify-content:space-between; align-items:center; background:#f8fafc; padding:6px 10px; border-radius:6px; border:1px solid #f1f5f9; font-size:12px;">
                    <div style="display:flex; align-items:center; gap:8px;">
                      <span style="display:inline-flex; align-items:center; background:#ecfdf5; color:#065f46; border:1px solid #10b981; font-weight:800; font-size:11.5px; padding:2px 8px; border-radius:4px;">
                        SL: ${it.quantity}
                      </span>
                      ${
                        it.unit_price
                          ? `
                        <span style="color:#475569;">
                          Đơn giá: <strong style="color:#0f172a; font-weight:700;">${formatMoney(it.unit_price)}</strong>
                        </span>
                      `
                          : ""
                      }
                    </div>
                    <span style="font-size:11px; color:#64748b; font-style:italic;">Chính hãng Jewels</span>
                  </div>
                </div>
              `;
              })
              .join("")}
          </div>
        </div>

        <div class="inv-summary-section" style="display:grid; gap:7px; font-size:13px; padding-top:12px; border-top:1px solid #e2e8f0;">
          <div class="inv-summary-line" style="display:flex; justify-content:space-between; color:#475569;"><span class="inv-summary-label">Tạm tính tiền hàng:</span> <strong class="inv-summary-val" style="color:#0f172a; font-size:13.5px;">${formatMoney(itemsSub)}</strong></div>
          ${disc > 0 ? `<div style="display:flex; justify-content:space-between; color:#15803d;"><span>Giảm giá:</span> <strong style="font-size:13.5px; color:#15803d;">-${formatMoney(disc)}</strong></div>` : ""}
          
          <div class="inv-summary-line" style="display:flex; justify-content:space-between; color:#475569;"><span class="inv-summary-label">Phí vận chuyển:</span> <strong class="${ship > 0 ? "inv-summary-val" : ""}" style="color:${ship > 0 ? "#0f172a" : "#15803d"}; font-size:13.5px;">${ship > 0 ? formatMoney(ship) : "Miễn phí"}</strong></div>
          <div style="display:flex; justify-content:space-between; align-items:center; background:linear-gradient(135deg, #f0fdf4 0%, #ecfdf5 100%); border:1.5px solid #10b981; border-radius:8px; padding:11px 14px; margin-top:6px; box-shadow:0 1px 3px rgba(16,185,129,0.1);">
            <span style="font-size:13px; font-weight:800; color:#065f46; text-transform:uppercase; letter-spacing:0.5px;">Tổng cộng thanh toán:</span>
            <strong style="font-size:19px; font-weight:900; color:#047857;">${formatMoney(total)}</strong>
          </div>
          <div class="inv-vat-note" style="text-align:right; font-size:11.5px; color:#64748b; font-style:italic; margin-top:4px;">
            (Đã bao gồm thuế VAT)
          </div>
        </div>
      </div>
    `,
    );
  };

  // ---------- 8. QUẢN LÝ NHẬP HÀNG ----------
  async function loadStock(keyword = "") {
    try {
      const [receipts, suppliers, products, categories] = await Promise.all([
        api("/receipts"),
        api("/suppliers"),
        api("/products"),
        api("/categories"),
      ]);
      state.stock = receipts;
      state.suppliers = suppliers;
      state.categories = categories;
      setProducts(products);

      const select = document.getElementById("stockSupplierSelect");
      if (select) {
        const activeSuppliers = suppliers.filter(
          (supplier) =>
            supplier.isActive === true ||
            (supplier.isActive === undefined &&
              ["Hoạt động", "Đang hợp tác"].includes(supplier.status)),
        );
        select.innerHTML =
          '<option value="">-- Chọn nhà cung cấp --</option>' +
          activeSuppliers
            .map(
              (supplier) =>
                `<option value="${Number(supplier.id)}">${escapeReceiptHtml(supplier.name)}</option>`,
            )
            .join("");
        select.disabled = activeSuppliers.length === 0;
        if (activeSuppliers.length === 0) {
          select.innerHTML =
            '<option value="">-- Không có nhà cung cấp đang hợp tác --</option>';
        }
      }

      const prodSelect = document.getElementById("stockProductSelect");
      if (prodSelect && products.length > 0) {
        prodSelect.innerHTML =
          '<option value="">-- Chọn sản phẩm --</option>' +
          products
            .map(
              (p) =>
                `<option value="${p.id}">${p.name} (Tồn hiện tại: ${p.stock})</option>`,
            )
            .join("");
      }

      renderStockTable(keyword);
    } catch (err) {
      toast("Lỗi tải phiếu nhập: " + err.message, "error");
    }
  }

  const RECEIPT_STATUS_ORDER = ["pending", "received"];
  const RECEIPT_STATUS_LABELS = {
    pending: "Chờ nhập kho",
    received: "Đã nhập kho",
  };

  function getReceiptStatusKey(receipt) {
    if (receipt.rawStatus === "approved") return "pending";
    if (RECEIPT_STATUS_ORDER.includes(receipt.rawStatus))
      return receipt.rawStatus;
    return (
      Object.keys(RECEIPT_STATUS_LABELS).find(
        (key) => RECEIPT_STATUS_LABELS[key] === receipt.status,
      ) || "pending"
    );
  }

  function escapeReceiptHtml(value) {
    return String(value ?? "").replace(
      /[&<>"']/g,
      (character) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[character],
    );
  }

  function formatReceiptVariantLabel(variant) {
    if (!variant) return "Mặc định";
    const parts = [
      variant.material,
      variant.gemstone,
      variant.size != null && variant.size !== "" ? `Size ${variant.size}` : "",
    ].filter(Boolean);
    const label = parts.length
      ? parts.join(" · ")
      : `Phiên bản #${variant.variant_id}`;
    const stock = Number(variant.stock_quantity);
    return Number.isFinite(stock) ? `${label} (Tồn: ${stock})` : label;
  }

  function renderReceiptVariantSlot(row, variants = []) {
    const slot = row?.querySelector(".receipt-variant-slot");
    if (!slot) return null;

    if (!variants.length) {
      slot.innerHTML = `
        <input type="text" class="receipt-variant-readonly" value="-- Chọn sản phẩm trước --" readonly disabled style="width:100%; padding:8px 10px; border-radius:8px; border:1px solid #d1d5db; font-size:13px; background:#f3f4f6; color:#6b7280;" />
        <input type="hidden" name="itemVariantId" value="" />
      `;
      return null;
    }

    if (variants.length === 1) {
      const onlyVariant = variants[0];
      const label = escapeReceiptHtml(formatReceiptVariantLabel(onlyVariant));
      slot.innerHTML = `
        <input type="text" class="receipt-variant-readonly" value="${label}" title="${label}" readonly style="width:100%; padding:8px 10px; border-radius:8px; border:1px solid #d1d5db; font-size:13px; background:#f3f4f6; color:#374151; cursor:default;" />
        <input type="hidden" name="itemVariantId" value="${Number(onlyVariant.variant_id)}" />
      `;
      return Number(onlyVariant.variant_id);
    }

    slot.innerHTML = `
      <select name="itemVariantId" class="receipt-variant-select" required style="width:100%; padding:8px 10px; border-radius:8px; border:1px solid #d1d5db; font-size:13px;">
        ${variants
          .map(
            (v) =>
              `<option value="${Number(v.variant_id)}">${escapeReceiptHtml(formatReceiptVariantLabel(v))}</option>`,
          )
          .join("")}
      </select>
    `;
    return Number(variants[0].variant_id);
  }

  function fillReceiptUnitCost(row, productId, variantId) {
    const costInput = row?.querySelector('[name="itemUnitCost"]');
    if (!costInput) return;
    costInput.title = "";
    costInput.value = "";
    if (!productId) return;

    const allProductCosts = (state.stock || [])
      .flatMap((receipt) =>
        (receipt.items || [])
          .filter((item) => Number(item.productId) === productId)
          .map((item) => ({
            receiptId: Number(receipt.id),
            detailId: Number(item.id),
            variantId: Number(item.variantId || 0),
            unitCost: Number(item.unitCost),
          })),
      )
      .filter((item) => Number.isFinite(item.unitCost) && item.unitCost >= 0)
      .sort((a, b) => a.receiptId - b.receiptId || a.detailId - b.detailId);

    const matchedCost =
      (variantId
        ? allProductCosts.find((item) => item.variantId === Number(variantId))
        : null) || allProductCosts[0];

    if (matchedCost) {
      costInput.value = String(matchedCost.unitCost);
      costInput.title =
        "Giá tham khảo từ lần nhập trước (bảng gr_details); bạn có thể chỉnh sửa.";
    }
  }

  function buildReceiptItemRow(index, mode = "existing") {
    const categoryOptions = (state.categories || [])
      .map(
        (category) =>
          `<option value="${Number(category.cat_id)}">${escapeReceiptHtml(category.name)}</option>`,
      )
      .join("");

    if (mode === "new") {
      return `
        <div class="receipt-item-row" data-index="${index}" data-product-mode="new" style="display:grid; grid-template-columns:minmax(220px, 1.8fr) minmax(130px, 1fr) 36px; gap:10px; align-items:end; padding:10px 12px; border:1px solid #e5e7eb; border-radius:10px; background:#f9fafb;">
          <strong class="receipt-item-heading" style="grid-column:1 / -1; font-size:12px; color:#1f2937;">Mặt hàng ${index + 1} · Sản phẩm mới</strong>
          <label class="receipt-new-product-name" style="font-size:12px; color:#374151; font-weight:600;">
            Tên sản phẩm mới
            <input name="itemProductName" type="text" maxlength="200" required placeholder="Nhập tên sản phẩm" style="width:100%; margin-top:6px; padding:8px 10px; border-radius:8px; border:1px solid #d1d5db; font-size:13px;" />
          </label>
          <div class="receipt-new-variants" style="display:flex; flex-direction:column; gap:8px;">
            ${buildReceiptNewVariantRow(0)}
          </div>
          <button type="button" class="receipt-add-variant" style="justify-self:start; margin-top:-2px; padding:6px 9px; border:1px solid #d1d5db; border-radius:7px; background:#fff; cursor:pointer; font-size:12px;">+ Thêm loại sản phẩm</button>
          <label class="receipt-new-category" style="font-size:12px; color:#374151; font-weight:600;">
            Danh mục
            <select name="itemCategoryId" required style="width:100%; margin-top:6px; padding:8px 10px; border-radius:8px; border:1px solid #d1d5db; font-size:13px;">
              <option value="">-- Chọn danh mục --</option>
              ${categoryOptions}
            </select>
          </label>
          <button type="button" class="receipt-remove-item receipt-new-product-remove" aria-label="Xóa hàng" title="Xóa hàng" style="height:40px; border:none; border-radius:8px; background:#fef2f2; color:#b91c1c; cursor:pointer; font-weight:700;">×</button>
        </div>
      `;
    }

    return `
      <div class="receipt-item-row" data-index="${index}" data-product-mode="existing" style="display:grid; grid-template-columns: minmax(115px, 0.9fr) minmax(150px, 1.35fr) minmax(155px, 1.3fr) minmax(72px, 0.55fr) minmax(115px, 0.9fr) 36px; gap:10px; align-items:end; padding:10px 12px; border:1px solid #e5e7eb; border-radius:10px; background:#f9fafb;">
        <strong class="receipt-item-heading" style="grid-column:1 / -1; font-size:12px; color:#1f2937;">Mặt hàng ${index + 1}</strong>
        <label style="font-size:12px; color:#374151; font-weight:600;">
          Danh mục
          <select name="itemCategoryFilter" class="receipt-category-filter" required style="width:100%; margin-top:6px; padding:8px 10px; border-radius:8px; border:1px solid #d1d5db; font-size:13px;">
            <option value="">-- Chọn danh mục --</option>
            ${categoryOptions}
          </select>
        </label>
        <label style="font-size:12px; color:#374151; font-weight:600;">
          Sản phẩm
          <select name="itemProductId" class="receipt-product-select" required disabled style="width:100%; margin-top:6px; padding:8px 10px; border-radius:8px; border:1px solid #d1d5db; font-size:13px;">
            <option value="">-- Chọn danh mục trước --</option>
          </select>
        </label>
        <label class="receipt-variant-field" style="font-size:12px; color:#374151; font-weight:600;">
          Loại sản phẩm
          <div class="receipt-variant-slot" style="margin-top:6px;">
            <input type="text" class="receipt-variant-readonly" value="-- Chọn sản phẩm trước --" readonly disabled style="width:100%; padding:8px 10px; border-radius:8px; border:1px solid #d1d5db; font-size:13px; background:#f3f4f6; color:#6b7280;" />
            <input type="hidden" name="itemVariantId" value="" />
          </div>
        </label>
        <label style="font-size:12px; color:#374151; font-weight:600;">
          SL
          <input name="itemQuantity" type="number" min="1" value="1" required style="width:100%; margin-top:6px; padding:8px 10px; border-radius:8px; border:1px solid #d1d5db; font-size:13px;" />
        </label>
        <label style="font-size:12px; color:#374151; font-weight:600;">
          Đơn giá nhập
          <input name="itemUnitCost" type="number" min="0" step="1000" placeholder="500000" required style="width:100%; margin-top:6px; padding:8px 10px; border-radius:8px; border:1px solid #d1d5db; font-size:13px;" />
        </label>
        <button type="button" class="receipt-remove-item" aria-label="Xóa hàng" title="Xóa hàng" style="height:40px; border:none; border-radius:8px; background:#fef2f2; color:#b91c1c; cursor:pointer; font-weight:700;">×</button>
      </div>
    `;
  }

  function buildReceiptNewVariantRow(index) {
    return `
      <div class="receipt-new-variant-row" data-variant-index="${index}" style="display:grid; grid-template-columns:minmax(120px, 1.2fr) minmax(70px, 0.55fr) minmax(120px, 1fr) 32px; gap:8px; align-items:end;">
        <label style="font-size:12px; color:#374151; font-weight:600;">
          Loại sản phẩm
          <input name="itemProductType" type="text" maxlength="200" placeholder="Không có thì để trống" style="width:100%; margin-top:6px; padding:8px 10px; border-radius:8px; border:1px solid #d1d5db; font-size:13px;" />
        </label>
        <label style="font-size:12px; color:#374151; font-weight:600;">
          SL
          <input name="itemQuantity" type="number" min="1" value="1" required style="width:100%; margin-top:6px; padding:8px 10px; border-radius:8px; border:1px solid #d1d5db; font-size:13px;" />
        </label>
        <label style="font-size:12px; color:#374151; font-weight:600;">
          Đơn giá nhập
          <input name="itemUnitCost" type="number" min="0" step="1000" required placeholder="500000" style="width:100%; margin-top:6px; padding:8px 10px; border-radius:8px; border:1px solid #d1d5db; font-size:13px;" />
        </label>
        <button type="button" class="receipt-remove-variant" aria-label="Xóa loại sản phẩm" title="Xóa loại sản phẩm" hidden style="height:36px; border:none; border-radius:8px; background:#fef2f2; color:#b91c1c; cursor:pointer; font-weight:700;">×</button>
      </div>
    `;
  }

  function renderStockTable(keyword = "") {
    const table = document.getElementById("stockTable");
    if (!table) return;
    const filter = String(keyword || "").toLowerCase();
    const rows = state.stock.filter((s) => {
      if (s.rawStatus === "cancelled") return false;
      const nameText = (s.productName || "").toLowerCase();
      const supplierText = (s.supplier || "").toLowerCase();
      const codeText = (s.code || "").toLowerCase();
      const statusText = String(s.status || "").toLowerCase();
      return (
        codeText.includes(filter) ||
        supplierText.includes(filter) ||
        nameText.includes(filter) ||
        statusText.includes(filter) ||
        String(s.note || "")
          .toLowerCase()
          .includes(filter)
      );
    });

    if (rows.length === 0) {
      removePaginationBar("stockTable");
      table.innerHTML =
        '<div class="admin-empty">Không tìm thấy phiếu nhập nào</div>';
      return;
    }

    rows.sort((a, b) => {
      const rankA = RECEIPT_STATUS_ORDER.indexOf(getReceiptStatusKey(a));
      const rankB = RECEIPT_STATUS_ORDER.indexOf(getReceiptStatusKey(b));
      const statusOrder = state.receiptSortDescending
        ? rankB - rankA
        : rankA - rankB;
      return statusOrder || new Date(b.date || 0) - new Date(a.date || 0);
    });

    const sortButton = document.getElementById("receiptSortBtn");
    if (sortButton) {
      sortButton.textContent = state.receiptSortDescending
        ? "Sắp xếp: Đã nhập kho trước"
        : "Sắp xếp: Chờ nhập kho trước";
      sortButton.setAttribute(
        "aria-pressed",
        String(state.receiptSortDescending),
      );
    }

    const pageRows = paginateList(
      "stockTable",
      rows,
      "phiếu nhập",
      () =>
        renderStockTable(document.getElementById("stockSearch")?.value || ""),
      `${state.receiptSortDescending ? "desc" : "asc"}::${filter}`,
    );

    // Giữ nguyên subform đang mở khi chuyển trang; chỉ ẩn nếu phiếu nhập không còn tồn tại
    if (
      state.selectedReceiptId !== null &&
      !(state.stock || []).some(
        (receipt) => Number(receipt.id) === Number(state.selectedReceiptId),
      )
    ) {
      state.selectedReceiptId = null;
    }

    const receiptGrid =
      "minmax(0, 0.75fr) minmax(0, 1.2fr) minmax(0, 0.9fr) minmax(0, 1fr) minmax(0, 1fr)";
    table.innerHTML =
      buildRowHeader(
        ["Mã phiếu", "Nhà cung cấp", "Ngày nhập", "Tổng tiền", "Trạng thái"],
        receiptGrid,
      ) +
      pageRows
        .map((item) => {
          return `
          <div class="admin-row clickable-row receipt-list-row receipt-status-${getReceiptStatusKey(item)} ${state.selectedReceiptId !== null && Number(state.selectedReceiptId) === Number(item.id) ? "selected-row" : ""}"
               id="receipt-row-${Number(item.id)}"
               role="button"
               tabindex="0"
               onclick="selectReceiptRow(${Number(item.id)})"
               onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();selectReceiptRow(${Number(item.id)})}"
               style="grid-template-columns: ${receiptGrid};">
            <strong class="receipt-list-code">${escapeReceiptHtml(item.code)}</strong>
            <span class="receipt-list-supplier">${escapeReceiptHtml(item.supplier || "--")}</span>
            <small class="receipt-list-date">${formatDate(item.date)}</small>
            <strong class="receipt-list-total" style="color:var(--admin-gold);">${formatMoney(item.totalAmount)}</strong>
            <span class="receipt-list-status">${renderStatusBadge(item.status || RECEIPT_STATUS_LABELS.received)}</span>
          </div>
        `;
        })
        .join("");

    renderReceiptDetailPanel(state.selectedReceiptId);
  }

  const receiptSortBtn = document.getElementById("receiptSortBtn");
  if (receiptSortBtn) {
    receiptSortBtn.addEventListener("click", () => {
      state.receiptSortDescending = !state.receiptSortDescending;
      renderStockTable(document.getElementById("stockSearch")?.value || "");
    });
  }

  const STOCK_SESSION_KEY =
    "jewels_admin_stock_" + String(session?.token || "").slice(-12);
  try {
    const savedReceiptId = sessionStorage.getItem(STOCK_SESSION_KEY);
    if (savedReceiptId)
      state.selectedReceiptId = Number(savedReceiptId) || null;
  } catch {}

  window.selectReceiptRow = (id) => {
    state.selectedReceiptId = id;
    try {
      sessionStorage.setItem(STOCK_SESSION_KEY, String(id));
    } catch {}
    document
      .querySelectorAll("#stockTable .admin-row.clickable-row")
      .forEach((row) => {
        row.classList.toggle(
          "selected-row",
          row.id === `receipt-row-${Number(id)}`,
        );
      });
    renderReceiptDetailPanel(id);
  };

  function renderReceiptDetailPanel(id) {
    const panel = document.getElementById("receiptDetailPanel");
    const layout = document.getElementById("stockManagementLayout");
    if (!panel) return;
    const receipt = id
      ? state.stock.find((item) => Number(item.id) === Number(id))
      : null;
    if (!receipt) {
      panel.hidden = true;
      panel.setAttribute("hidden", "");
      if (layout) layout.classList.add("no-detail");
      panel.innerHTML = "";
      return;
    }

    panel.hidden = false;
    panel.removeAttribute("hidden");
    if (layout) layout.classList.remove("no-detail");

    const statusKey = getReceiptStatusKey(receipt);
    const isPending = statusKey === "pending";
    const statusLabel =
      RECEIPT_STATUS_LABELS[statusKey] || receipt.status || "Đã nhập kho";
    const items = receipt.items || [];
    const totalQuantity = items.reduce(
      (sum, item) => sum + (Number(item.quantity) || 0),
      0,
    );
    const itemsTotal = items.reduce((sum, item) => {
      const qty = Number(item.quantity || 0);
      const unitCost = Number(item.unitCost || 0);
      return sum + Number(item.subtotal || qty * unitCost);
    }, 0);
    const grandTotal = Number(receipt.totalAmount || itemsTotal || 0);
    const avgUnitCost =
      totalQuantity > 0 ? Math.round(grandTotal / totalQuantity) : 0;

    const supplierObj = Array.isArray(state.suppliers)
      ? state.suppliers.find(
          (s) =>
            (receipt.supplierId &&
              Number(s.id) === Number(receipt.supplierId)) ||
            String(s.name || "")
              .trim()
              .toLowerCase() ===
              String(receipt.supplier || "")
                .trim()
                .toLowerCase(),
        )
      : null;

    const findReceiptProduct = (it) => {
      if (!Array.isArray(state.products)) return null;
      return (
        state.products.find(
          (p) =>
            (it.productId && Number(p.id) === Number(it.productId)) ||
            String(p.name || "")
              .trim()
              .toLowerCase() ===
              String(it.productName || "")
                .trim()
                .toLowerCase(),
        ) || null
      );
    };

    const resolveReceiptItemImg = (it, prod) => {
      let url = it.imageUrl || it.image_url || prod?.image;
      if (!url) return "../shared/images/product-item1.jpg";
      if (
        url.startsWith("http://") ||
        url.startsWith("https://") ||
        url.startsWith("data:") ||
        url.startsWith("/") ||
        url.startsWith("../")
      ) {
        return url;
      }
      return "../" + url.replace(/^\.?\//, "");
    };

    const itemsHtml =
      items.length > 0
        ? items
            .map((item) => {
              const prod = findReceiptProduct(item);
              const qty = Number(item.quantity || 0);
              const unitCost = Number(item.unitCost || 0);
              const subtotalNum = Number(item.subtotal || qty * unitCost);
              const specs = [item.productType, prod?.category]
                .filter(Boolean)
                .join(" · ");
              const sellPrice = Number(prod?.price || 0);

              return `
            <div class="inv-sf-prod-row">
              <div class="inv-sf-prod-cell">
                <img class="inv-sf-prod-thumb" src="${escapeReceiptHtml(resolveReceiptItemImg(item, prod))}" alt="${escapeReceiptHtml(item.productName || "Sản phẩm")}" onerror="this.src='../shared/images/product-item1.jpg'" />
                <div class="inv-sf-prod-info">
                  <span class="inv-sf-prod-name">${escapeReceiptHtml(item.productName || "Sản phẩm")}</span>
                  ${specs ? `<span class="inv-sf-prod-spec">${escapeReceiptHtml(specs)}</span>` : ""}
                </div>
              </div>
              <div class="inv-sf-qty-cell">${qty} Món</div>
              <div class="inv-sf-price-cell">
                <span class="inv-sf-price-orig">Nhập: ${formatMoney(unitCost)}</span>
                <span class="inv-sf-price-disc">
                  ${sellPrice > 0 ? `Bán: ${formatMoney(sellPrice)}` : "Giá nhập kho"}
                </span>
              </div>
              <div class="inv-sf-sub-cell">${formatMoney(subtotalNum)}</div>
            </div>
          `;
            })
            .join("")
        : `<div class="inv-sf-empty-row">Phiếu chưa có chi tiết mặt hàng.</div>`;

    panel.innerHTML = `
      <div class="inv-sf-wrap">
        <div class="inv-sf-topbar">
          <div class="inv-sf-topbar-left">
            <h3 class="inv-sf-title">Chi tiết ${escapeReceiptHtml(receipt.code)}</h3>
            ${isPending ? `<span class="inv-sf-pending-tag">Chờ nhập kho</span>` : ""}
          </div>
          <button type="button" class="inv-sf-pdf-btn" onclick="printReceiptDetail(${Number(receipt.id)})">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/>
            </svg>
            <span>Xuất PDF</span>
          </button>
        </div>

        <div class="inv-sf-body">
          <!-- KHỐI 1: TỔNG KẾT PHIẾU NHẬP -->
          <section class="inv-sf-card">
            <div class="inv-sf-card-head">
              <span class="inv-sf-card-title is-pay">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="20" height="14" x="2" y="5" rx="2"/><circle cx="12" cy="12" r="2.5"/></svg>
                Tổng kết phiếu nhập
              </span>
              <span class="inv-sf-total-inline">
                <span class="inv-sf-total-lbl"></span>
                <strong class="inv-sf-total-val">${formatMoney(grandTotal)}</strong>
              </span>
            </div>
          </section>

          <!-- KHỐI 2: SẢN PHẨM TRONG PHIẾU NHẬP -->
          <section class="inv-sf-card">
            <div class="inv-sf-card-head">
              <span class="inv-sf-card-title is-prod">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m7.5 4.27 9 5.15"/><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/></svg>
                Sản phẩm trong phiếu nhập
              </span>
              <span class="inv-sf-card-meta">${items.length} loại · ${totalQuantity} sản phẩm</span>
            </div>

            <div class="inv-sf-table-head">
              <span>Sản phẩm</span>
              <span>SL</span>
              <span>Đơn giá nhập</span>
              <span style="text-align:right;">Thành tiền</span>
            </div>
            <div class="inv-sf-prod-list">${itemsHtml}</div>
          </section>

          <!-- KHỐI 3: THÔNG TIN CHUNG -->
          <section class="inv-sf-card">
            <div class="inv-sf-card-head">
              <span class="inv-sf-card-title is-info">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
                Thông tin chung
              </span>
              <span class="inv-sf-card-meta">${escapeReceiptHtml(formatDate(receipt.date))}</span>
            </div>

            <div class="inv-sf-info-grid">
              <div class="inv-sf-kv">
                <span class="inv-sf-k">Nhà cung cấp</span>
                <strong class="inv-sf-v">${escapeReceiptHtml(receipt.supplier || "--")}</strong>
              </div>
              <div class="inv-sf-kv">
                <span class="inv-sf-k">Số điện thoại</span>
                <strong class="inv-sf-v">${escapeReceiptHtml(supplierObj?.phone || "Không có SĐT")}</strong>
              </div>
              <div class="inv-sf-kv is-full">
                <span class="inv-sf-k">Địa chỉ nhà cung cấp</span>
                <strong class="inv-sf-v">${escapeReceiptHtml(supplierObj?.address || "Chưa cập nhật địa chỉ")}</strong>
              </div>
              <div class="inv-sf-kv">
                <span class="inv-sf-k">Email liên hệ</span>
                <strong class="inv-sf-v">${escapeReceiptHtml(supplierObj?.email || "--")}</strong>
              </div>
              <div class="inv-sf-kv">
                <span class="inv-sf-k">Mã phiếu nhập</span>
                <strong class="inv-sf-v">${escapeReceiptHtml(receipt.code)}</strong>
              </div>
              <div class="inv-sf-kv is-full">
                <span class="inv-sf-k">Ghi chú</span>
                <strong class="inv-sf-v">${escapeReceiptHtml(receipt.note || "Không có ghi chú")}</strong>
              </div>
            </div>
          </section>
        </div>

        <div class="inv-sf-footer">
          <span class="inv-sf-footer-lbl">Xử lý phiếu nhập</span>
          ${
            isPending
              ? `<button type="button" class="inv-sf-action-btn" onclick="updateReceiptStatus(${Number(receipt.id)}, 'received')">Xác nhận đã nhập kho</button>`
              : `<span class="inv-sf-footer-status">${escapeReceiptHtml(statusLabel)}</span>`
          }
        </div>
      </div>
    `;
  }

  window.printReceiptDetail = (id) => {
    const receipt = state.stock.find((item) => Number(item.id) === Number(id));
    if (!receipt) return;
    const printWindow = window.open("", "_blank", "width=800,height=700");
    if (!printWindow) {
      alert("Trình duyệt đã chặn cửa sổ in. Vui lòng cho phép popup.");
      return;
    }
    const statusKey = getReceiptStatusKey(receipt);
    const statusLabel =
      RECEIPT_STATUS_LABELS[statusKey] || receipt.status || "Đã nhập kho";
    const items = receipt.items || [];
    const supplierObj = Array.isArray(state.suppliers)
      ? state.suppliers.find(
          (s) =>
            (receipt.supplierId &&
              Number(s.id) === Number(receipt.supplierId)) ||
            String(s.name || "")
              .trim()
              .toLowerCase() ===
              String(receipt.supplier || "")
                .trim()
                .toLowerCase(),
        )
      : null;

    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>Phiếu nhập kho ${escapeReceiptHtml(receipt.code)}</title>
        <style>
          body { font-family: 'Segoe UI', Arial, sans-serif; padding: 30px; color: #222; }
          .po-header { display: flex; justify-content: space-between; border-bottom: 2px solid #b98a3e; padding-bottom: 15px; margin-bottom: 20px; }
          .logo { font-size: 22px; font-weight: 700; color: #1b382b; }
          table { width: 100%; border-collapse: collapse; margin: 20px 0; }
          th, td { border: 1px solid #ddd; padding: 10px; text-align: left; font-size: 13px; }
          th { background: #f8f6f0; }
          .text-right { text-align: right; }
          .total-box { margin-top: 20px; float: right; width: 320px; }
          .total-box div { display: flex; justify-content: space-between; padding: 4px 0; font-size: 13px; }
          .total-final { font-size: 16px; font-weight: 700; color: #1b382b; border-top: 1px solid #333; margin-top: 6px; padding-top: 6px; }
          @media print { button { display: none; } }
        </style>
      </head>
      <body>
        <div class="po-header">
          <div>
            <div class="logo">SAIGON JEWELRY</div>
            <p style="margin: 4px 0; font-size: 12px; color: #666;">Trụ sở chính: TP. Hồ Chí Minh | MST: 0312345678</p>
          </div>
          <div style="text-align: right;">
            <h2 style="margin: 0; font-size: 18px; color: #b98a3e;">PHIẾU NHẬP KHO</h2>
            <p style="margin: 4px 0; font-weight: 600;">Số: ${escapeReceiptHtml(receipt.code)}</p>
            <p style="margin: 0; font-size: 12px; color: #666;">Ngày nhập: ${escapeReceiptHtml(formatDate(receipt.date))}</p>
          </div>
        </div>
        <div>
          <p><strong>Nhà cung cấp:</strong> ${escapeReceiptHtml(receipt.supplier || "--")}</p>
          <p><strong>Số điện thoại:</strong> ${escapeReceiptHtml(supplierObj?.phone || "--")}</p>
          <p><strong>Địa chỉ:</strong> ${escapeReceiptHtml(supplierObj?.address || "--")}</p>
          <p><strong>Trạng thái:</strong> ${escapeReceiptHtml(statusLabel)}</p>
          ${receipt.note ? `<p><strong>Ghi chú:</strong> ${escapeReceiptHtml(receipt.note)}</p>` : ""}
        </div>
        <table>
          <thead>
            <tr>
              <th>STT</th>
              <th>Mặt hàng</th>
              <th class="text-right">SL</th>
              <th class="text-right">Đơn giá nhập</th>
              <th class="text-right">Thành tiền</th>
            </tr>
          </thead>
          <tbody>
            ${
              items.length
                ? items
                    .map(
                      (it, idx) => `
              <tr>
                <td>${idx + 1}</td>
                <td>${escapeReceiptHtml(it.productName || "Sản phẩm")}${it.productType ? `<br><small>${escapeReceiptHtml(it.productType)}</small>` : ""}</td>
                <td class="text-right">${Number(it.quantity || 0)}</td>
                <td class="text-right">${formatMoney(it.unitCost)}</td>
                <td class="text-right">${formatMoney(it.subtotal || Number(it.quantity || 0) * Number(it.unitCost || 0))}</td>
              </tr>
            `,
                    )
                    .join("")
                : `<tr><td colspan="5">Chưa có chi tiết mặt hàng</td></tr>`
            }
          </tbody>
        </table>
        <div class="total-box">
          <div><span>Tổng số lượng:</span> <strong>${items.reduce((s, it) => s + Number(it.quantity || 0), 0)} sản phẩm</strong></div>
          <div class="total-final"><span>Tổng tiền nhập:</span> <span>${formatMoney(receipt.totalAmount)}</span></div>
        </div>
        <div style="clear:both; margin-top: 80px; text-align: center;">
          <button onclick="window.print()" style="padding: 10px 24px; background: #1b382b; color: #fff; border: none; border-radius: 6px; cursor: pointer; font-weight: 600;">In / Lưu PDF</button>
        </div>
      </body>
      </html>
    `);
    printWindow.document.close();
  };

  window.updateReceiptStatus = async (id, status) => {
    const actionLabels = {
      received: "xác nhận hàng đã nhập kho và cộng tồn kho",
    };
    const confirmation = {
      received:
        "Xác nhận hàng đã thực tế nhập kho? Tồn kho sẽ được cộng theo các mặt hàng trong phiếu.",
    };
    if (!actionLabels[status]) return;
    if (!confirm(confirmation[status])) return;

    try {
      await api(`/receipts/${id}/status`, {
        method: "PATCH",
        body: { status },
      });
      toast(`Đã ${actionLabels[status]} thành công.`, "success");
      await loadStock(document.getElementById("stockSearch")?.value || "");
      if (status === "received") {
        await Promise.all([loadProducts(), loadOverview()]);
      }
    } catch (err) {
      toast("Không thể cập nhật phiếu nhập: " + err.message, "error");
    }
  };

  // ---------- 9. QUẢN LÝ NHÀ CUNG CẤP ----------
  async function loadSuppliers(keyword = "") {
    try {
      const data = await api("/suppliers");
      state.suppliers = data;
      renderSuppliersTable(keyword);
    } catch (err) {
      toast("Lỗi tải nhà cung cấp: " + err.message, "error");
    }
  }

  function renderSuppliersTable(keyword = "") {
    const table = document.getElementById("suppliersTable");
    if (!table) return;
    const filter = String(keyword || "").toLowerCase();
    const rows = state.suppliers.filter(
      (s) =>
        s.name.toLowerCase().includes(filter) ||
        s.phone.toLowerCase().includes(filter) ||
        s.email.toLowerCase().includes(filter),
    );

    // Sắp xếp trạng thái hiện hữu (Hoạt động / Đang hợp tác) xếp từ trên xuống dưới
    rows.sort((a, b) => {
      const isActA = Boolean(
        a.isActive || a.status === "Hoạt động" || a.status === "Đang hợp tác",
      );
      const isActB = Boolean(
        b.isActive || b.status === "Hoạt động" || b.status === "Đang hợp tác",
      );
      if (isActA !== isActB) return isActA ? -1 : 1;
      return String(a.name || "").localeCompare(String(b.name || ""));
    });

    if (rows.length === 0) {
      removePaginationBar("suppliersTable");
      table.innerHTML =
        '<div class="admin-empty">Không tìm thấy nhà cung cấp nào</div>';
      state.selectedSupplierId = null;
      renderSupplierDetailPanel(null, true);
      return;
    }

    const pageRows = paginateList(
      "suppliersTable",
      rows,
      "nhà cung cấp",
      () =>
        renderSuppliersTable(
          document.getElementById("supplierSearch")?.value || "",
        ),
      filter,
    );

    if (!pageRows.some((s) => s.id === state.selectedSupplierId)) {
      state.selectedSupplierId = pageRows[0].id;
    }

    const grid =
      "minmax(140px, 1.5fr) minmax(100px, 1fr) minmax(120px, 1.2fr) minmax(130px, 1.4fr) minmax(95px, 1fr) minmax(100px, 1fr)";
    table.innerHTML =
      buildRowHeader(
        [
          "Tên đối tác",
          "Số điện thoại",
          "Email liên hệ",
          "Địa chỉ",
          "Trạng thái",
          "Thao tác",
        ],
        grid,
      ) +
      pageRows
        .map(
          (item) => `
        <div class="admin-row clickable-row ${state.selectedSupplierId === item.id ? "selected-row" : ""}"
             id="supplier-row-${item.id}"
             onclick="selectSupplierRow(${item.id})"
             style="grid-template-columns: ${grid};">
          <strong>${item.name}</strong>
          <span>${item.phone || "--"}</span>
          <small style="color:#666;">${item.email || "--"}</small>
          <small>${item.address || "--"}</small>
          <span>${renderStatusBadge(item.status)}</span>
          <div class="table-actions" onclick="event.stopPropagation()">
            <button type="button" class="mini-btn" onclick="editSupplier(${item.id})">Sửa</button>
            <button type="button" class="mini-btn danger" onclick="deleteSupplier(${item.id})">Xóa</button>
          </div>
        </div>
      `,
        )
        .join("");

    renderSupplierDetailPanel(state.selectedSupplierId);
  }

  window.selectSupplierRow = (id) => {
    state.selectedSupplierId = id;
    document
      .querySelectorAll("#suppliersTable .admin-row.clickable-row")
      .forEach((row) => {
        row.classList.toggle("selected-row", row.id === `supplier-row-${id}`);
      });
    renderSupplierDetailPanel(id);
  };

  function renderSupplierDetailPanel(id, noResults = false) {
    const panel = document.getElementById("supplierDetailPanel");
    if (!panel) return;
    const supplier = state.suppliers.find((s) => s.id === id);
    if (!supplier) {
      panel.innerHTML = `
        <div class="admin-detail-placeholder">
          <span style="font-size:36px; display:block; margin-bottom:12px;">🏭</span>
          <h4>${noResults ? "Không có nhà cung cấp" : "Chi tiết nhà cung cấp"}</h4>
          <p>${noResults ? "Không tìm thấy nhà cung cấp phù hợp với điều kiện tìm kiếm." : "Nhấp vào một dòng trong bảng bên cạnh để xem toàn bộ thông tin chi tiết nhà cung cấp."}</p>
        </div>
      `;
      return;
    }

    const isActive = Boolean(
      supplier.isActive ||
      supplier.status === "Hoạt động" ||
      supplier.status === "Đang hợp tác",
    );
    const email = String(supplier.email || "").trim();

    panel.innerHTML = `
      <div class="side-detail-content">
        <div class="side-detail-header" style="margin-bottom:14px;">
          <div>
            <p class="account-eyebrow" style="margin-bottom:5px;">CHI TIẾT NHÀ CUNG CẤP</p>
            <h3 style="font-size:19px;">${escapeReceiptHtml(supplier.name)}</h3>
            <small style="color:var(--admin-muted); font-size:12px;">Mã đối tác: #NCC-${supplier.id}</small>
          </div>
          ${renderStatusBadge(supplier.status)}
        </div>

        <div style="display:grid;gap:12px;padding:12px;background:var(--admin-paper);border-radius:8px;">
          <div><small style="display:block;color:var(--admin-muted);margin-bottom:3px;">Tên nhà cung cấp</small><strong>${escapeReceiptHtml(supplier.name)}</strong></div>
          <div><small style="display:block;color:var(--admin-muted);margin-bottom:3px;">Số điện thoại</small><strong>${escapeReceiptHtml(supplier.phone || "--")}</strong></div>
          <div><small style="display:block;color:var(--admin-muted);margin-bottom:3px;">Email liên hệ</small>${
            email
              ? `<strong><a href="mailto:${escapeReceiptHtml(email)}" style="color:var(--admin-green);">${escapeReceiptHtml(email)}</a></strong>`
              : "<strong>--</strong>"
          }</div>
          <div><small style="display:block;color:var(--admin-muted);margin-bottom:3px;">Địa chỉ</small><strong>${escapeReceiptHtml(supplier.address || "--")}</strong></div>
        </div>

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:14px;">
          <div><small style="display:block;color:var(--admin-muted);margin-bottom:3px;">Ngày tạo</small><strong>${supplier.createdAt ? formatDateTime(supplier.createdAt) : "--"}</strong></div>
          <div><small style="display:block;color:var(--admin-muted);margin-bottom:3px;">Trạng thái hợp tác</small><strong style="color:${isActive ? "#047857" : "#991b1b"};">${isActive ? "Đang hợp tác" : "Ngừng hợp tác"}</strong></div>
        </div>
      </div>
    `;
  }

  window.editSupplier = (id) => {
    const item = state.suppliers.find((s) => s.id === id);
    if (!item) return;
    const form = document.getElementById("supplierForm");
    form.querySelector('[name="id"]').value = item.id;
    form.querySelector('[name="name"]').value = item.name;
    form.querySelector('[name="phone"]').value = item.phone || "";
    form.querySelector('[name="email"]').value = item.email || "";
    form.querySelector('[name="address"]').value = item.address || "";
    form.querySelector('[name="status"]').value = item.status;
    document.getElementById("supplierFormTitle").textContent =
      "Cập nhật nhà cung cấp";
    openFormModal("suppliersModal");
  };

  window.deleteSupplier = async (id) => {
    if (!confirm("Bạn có chắc muốn ngừng hợp tác với nhà cung cấp này?"))
      return;
    try {
      await api(`/suppliers/${id}`, { method: "DELETE" });
      toast("Đã chuyển trạng thái nhà cung cấp!");
      loadSuppliers();
    } catch (err) {
      toast("Lỗi: " + err.message, "error");
    }
  };

  // ---------- 10. THỐNG KÊ & BÁO CÁO KINH DOANH ----------
  let currentAnalyticsPeriod = "quarter";

  function initAnalyticsInputs() {
    const now = new Date();
    const curYear = now.getFullYear();

    // Bộ lọc tháng của khung lọc chung: năm + tháng (có "Tất cả" = cả 12 tháng)
    const mYearSelect = document.getElementById("analyticsMonthYearSelect");
    if (mYearSelect && mYearSelect.options.length === 0) {
      for (let y = curYear; y >= curYear - 3; y--) {
        const opt = document.createElement("option");
        opt.value = String(y);
        opt.textContent = `Năm ${y}`;
        mYearSelect.appendChild(opt);
      }
      mYearSelect.value = String(curYear);
    }
    const mSelect = document.getElementById("analyticsMonthSelect");
    if (mSelect && mSelect.options.length === 0) {
      const allOpt = document.createElement("option");
      allOpt.value = "all";
      allOpt.textContent = "Tất cả";
      mSelect.appendChild(allOpt);
      for (let m = 1; m <= 12; m++) {
        const opt = document.createElement("option");
        opt.value = String(m);
        opt.textContent = `Tháng ${m}`;
        mSelect.appendChild(opt);
      }
      mSelect.value = "all";
    }

    const ySelect = document.getElementById("analyticsYearSelect");
    if (ySelect && ySelect.options.length === 0) {
      // Danh sách năm: 3 năm trước + năm hiện tại, sắp xếp giảm dần
      const now = new Date();
      const thisYear = now.getFullYear();
      for (let y = thisYear; y >= thisYear - 3; y--) {
        const opt = document.createElement("option");
        opt.value = String(y);
        opt.textContent = `Năm ${y}`;
        ySelect.appendChild(opt);
      }
      ySelect.value = String(thisYear);
    }

    const yQuarterSelect = document.getElementById(
      "analyticsQuarterYearSelect",
    );
    if (yQuarterSelect && yQuarterSelect.options.length === 0) {
      for (let y = curYear; y >= curYear - 3; y--) {
        const opt = document.createElement("option");
        opt.value = String(y);
        opt.textContent = `Năm ${y}`;
        yQuarterSelect.appendChild(opt);
      }
      yQuarterSelect.value = String(curYear);
    }

    // Input mặc định cho bộ lọc pill của 2 bảng báo cáo chính (tổng thu-chi-lợi nhuận & sản phẩm × quý)
    ["sum", "prod"].forEach((pre) => {
      const pMonthYear = document.getElementById(`${pre}MonthYearSelect`);
      if (pMonthYear && pMonthYear.options.length === 0) {
        for (let y = curYear; y >= curYear - 3; y--) {
          const opt = document.createElement("option");
          opt.value = String(y);
          opt.textContent = `Năm ${y}`;
          pMonthYear.appendChild(opt);
        }
        pMonthYear.value = String(curYear);
      }
      const pMonthSel = document.getElementById(`${pre}MonthSelect`);
      if (pMonthSel && pMonthSel.options.length === 0) {
        const allOpt = document.createElement("option");
        allOpt.value = "all";
        allOpt.textContent = "Tất cả";
        pMonthSel.appendChild(allOpt);
        for (let m = 1; m <= 12; m++) {
          const opt = document.createElement("option");
          opt.value = String(m);
          opt.textContent = `Tháng ${m}`;
          pMonthSel.appendChild(opt);
        }
        pMonthSel.value = "all";
      }
      const pQuarterYear = document.getElementById(`${pre}QuarterYearSelect`);
      if (pQuarterYear && pQuarterYear.options.length === 0) {
        for (let y = curYear; y >= curYear - 3; y--) {
          const opt = document.createElement("option");
          opt.value = String(y);
          opt.textContent = `Năm ${y}`;
          pQuarterYear.appendChild(opt);
        }
        pQuarterYear.value = String(curYear);
      }
      const pQuarterSel = document.getElementById(`${pre}QuarterSelect`);
      if (pQuarterSel && pQuarterSel.options.length === 0) {
        const allOpt = document.createElement("option");
        allOpt.value = "all";
        allOpt.textContent = "Tất cả";
        pQuarterSel.appendChild(allOpt);
        for (let q = 1; q <= 4; q++) {
          const opt = document.createElement("option");
          opt.value = String(q);
          opt.textContent = `Quý ${q}`;
          pQuarterSel.appendChild(opt);
        }
        pQuarterSel.value = "all";
      }
      const pQuarterMonth = document.getElementById(`${pre}QuarterMonthSelect`);
      if (
        pQuarterMonth &&
        (pQuarterMonth.options.length === 0 ||
          pQuarterMonth.dataset.quarter !== String(pQuarterSel?.value || 1))
      ) {
        buildQuarterMonthOptions(pQuarterMonth, pQuarterSel?.value, true, true);
      }
      syncQuarterMonthControl(pQuarterSel, pQuarterMonth);
      const pYear = document.getElementById(`${pre}YearSelect`);
      if (pYear && pYear.options.length === 0) {
        for (let y = curYear; y >= curYear - 3; y--) {
          const opt = document.createElement("option");
          opt.value = String(y);
          opt.textContent = `Năm ${y}`;
          pYear.appendChild(opt);
        }
        pYear.value = String(curYear);
      }
    });

    initQuarterSelects();
  }

  // Tháng trong quý: chỉ cho chọn "Tất cả" hoặc 1 trong 3 tháng của quý đang chọn
  function buildQuarterMonthOptions(
    sel,
    quarter,
    includeAll = true,
    preserveCurrent = false,
  ) {
    if (!sel) return;
    const qNum = Math.min(Math.max(1, Number(quarter) || 1), 4);
    const prevVal = sel.value;
    sel.innerHTML = "";
    if (includeAll) {
      const allOpt = document.createElement("option");
      allOpt.value = "all";
      allOpt.textContent = "Tất cả";
      sel.appendChild(allOpt);
    }
    const start = (qNum - 1) * 3 + 1;
    for (let m = start; m < start + 3; m++) {
      const opt = document.createElement("option");
      opt.value = String(m).padStart(2, "0");
      opt.textContent = `Tháng ${m}`;
      sel.appendChild(opt);
    }
    sel.dataset.quarter = String(qNum);
    if (
      preserveCurrent &&
      prevVal &&
      Array.from(sel.options).some((o) => o.value === prevVal)
    ) {
      sel.value = prevVal;
    } else {
      sel.value = includeAll ? "all" : String(start).padStart(2, "0");
    }
  }

  function initQuarterSelects() {
    const qNow = Math.floor(new Date().getMonth() / 3) + 1;
    [
      [
        "analyticsQuarterSelect",
        "analyticsQuarterMonthSelect",
        "analyticsQuarterMonthLabel",
      ],
    ].forEach(([qId, mId, labelId]) => {
      const qSel = document.getElementById(qId);
      const mSel = document.getElementById(mId);
      if (qSel && qSel.options.length === 0) {
        const allOpt = document.createElement("option");
        allOpt.value = "all";
        allOpt.textContent = "Tất cả";
        qSel.appendChild(allOpt);
        for (let q = 1; q <= 4; q++) {
          const opt = document.createElement("option");
          opt.value = String(q);
          opt.textContent = `Quý ${q}`;
          qSel.appendChild(opt);
        }
        qSel.value = "all";
      }
      const targetQ = String(qSel?.value || "all");
      if (
        mSel &&
        targetQ !== "all" &&
        (mSel.options.length === 0 || mSel.dataset.quarter !== targetQ)
      ) {
        buildQuarterMonthOptions(mSel, targetQ, true, true);
      }
      syncQuarterMonthControl(qSel, mSel, document.getElementById(labelId));
    });
  }

  // Ẩn dropdown "tháng trong quý" khi chọn quý = Tất cả (lúc đó cột là 4 quý)
  function syncQuarterMonthControl(qSel, mSel, labelEl) {
    if (!mSel) return;
    const isAll = !qSel || qSel.value === "all";
    mSel.style.display = isAll ? "none" : "";
    if (labelEl) labelEl.style.display = isAll ? "none" : "";
    if (isAll) mSel.value = "all";
  }

  function renderDonutChart(statusCounts = {}) {
    const svg = document.getElementById("analyticsDonutSvg");
    const ringBox = document.getElementById("analyticsStatusRing");
    const centerVal = document.getElementById("donutCenterValue");
    const orderCountEl = document.getElementById("donutOrderCount");

    const STATUS_CONFIG = [
      {
        key: "delivered",
        label: "Đã giao thành công",
        color: "#10b981",
        bg: "rgba(16, 185, 129, 0.12)",
      },
      {
        key: "processing",
        label: "Đã xác nhận",
        color: "#f59e0b",
        bg: "rgba(245, 158, 11, 0.12)",
      },
      {
        key: "shipped",
        label: "Đang giao hàng",
        color: "#3b82f6",
        bg: "rgba(59, 130, 246, 0.12)",
      },
      {
        key: "pending",
        label: "Đang chờ duyệt",
        color: "#ca8a04",
        bg: "rgba(202, 138, 4, 0.12)",
      },
      {
        key: "cancelled",
        label: "Đã hủy",
        color: "#ef4444",
        bg: "rgba(239, 68, 68, 0.12)",
      },
      {
        key: "returned",
        label: "Đã hoàn hàng",
        color: "#8b5cf6",
        bg: "rgba(139, 92, 246, 0.12)",
      },
    ];

    const total = Object.values(statusCounts).reduce(
      (a, b) => a + Number(b || 0),
      0,
    );
    if (centerVal) centerVal.textContent = total;
    if (orderCountEl) orderCountEl.textContent = `Tổng: ${total} đơn`;

    if (!svg) return;

    if (total === 0) {
      svg.innerHTML = `
        <circle cx="21" cy="21" r="15.91549430918954" fill="transparent" stroke="#e5ebe4" stroke-width="4.8"></circle>
      `;
      if (ringBox) {
        ringBox.innerHTML =
          '<div style="color:var(--admin-muted); font-size:12px; padding:12px;">Chưa có đơn hàng trong khoảng thời gian này</div>';
      }
      return;
    }

    let accumulatedPercent = 0;
    const slices = [];
    const legendItems = [];

    STATUS_CONFIG.forEach((cfg) => {
      const count = Number(statusCounts[cfg.key] || 0);
      if (count === 0) return;
      const pct = (count / total) * 100;
      const roundedPct = Math.round(pct * 10) / 10;
      const dashArray = `${pct} ${100 - pct}`;
      const dashOffset = -accumulatedPercent;

      slices.push(`
        <circle class="donut-slice"
          cx="21" cy="21" r="15.91549430918954"
          stroke="${cfg.color}"
          stroke-dasharray="${dashArray}"
          stroke-dashoffset="${dashOffset}"
          data-status="${cfg.key}">
          <title>${cfg.label}: ${count} đơn (${roundedPct}%)</title>
        </circle>
      `);

      legendItems.push(`
        <div class="donut-legend-card" data-status="${cfg.key}">
          <div class="donut-legend-header">
            <div style="display:flex; align-items:center; gap:8px;">
              <span class="donut-legend-dot" style="background:${cfg.color};"></span>
              <span class="donut-legend-title">${cfg.label}</span>
            </div>
            <div style="display:flex; align-items:center; gap:6px;">
              <strong class="donut-legend-count">${count} đơn</strong>
              <span class="donut-legend-badge" style="color:${cfg.color}; background:${cfg.bg};">${roundedPct}%</span>
            </div>
          </div>
          <div class="donut-legend-track">
            <div class="donut-legend-bar" style="width:${roundedPct}%; background:${cfg.color};"></div>
          </div>
        </div>
      `);

      accumulatedPercent += pct;
    });

    svg.innerHTML = `
      <circle cx="21" cy="21" r="15.91549430918954" fill="transparent" stroke="#f0f4f0" stroke-width="4.8"></circle>
      ${slices.join("")}
    `;

    if (ringBox) {
      ringBox.innerHTML = legendItems.join("");
    }
  }

  function renderBreakdownTable(breakdown = [], period = "month") {
    const table = document.getElementById("analyticsBreakdownTable");
    const titleEl = document.getElementById("breakdownTableTitle");
    if (!table) return;

    if (titleEl) {
      if (period === "day")
        titleEl.textContent =
          "Bảng số liệu chi tiết doanh thu & chi phí theo từng ngày";
      else if (period === "quarterAll")
        titleEl.textContent =
          "Bảng số liệu chi tiết doanh thu & chi phí theo 4 quý";
      else if (period === "quarter")
        titleEl.textContent =
          "Bảng số liệu chi tiết doanh thu & chi phí theo 3 tháng trong quý";
      else if (period === "year")
        titleEl.textContent =
          "Bảng số liệu chi tiết doanh thu & chi phí theo 12 tháng";
      else if (period === "quarter")
        titleEl.textContent =
          "Bảng số liệu chi tiết doanh thu & chi phí theo quý";
      else
        titleEl.textContent =
          "Bảng số liệu chi tiết doanh thu & chi phí theo từng ngày trong tháng";
    }

    if (!breakdown || breakdown.length === 0) {
      table.innerHTML =
        '<div class="admin-empty">Không có dữ liệu trong khoảng thời gian này</div>';
      return;
    }

    // Theo năm (12 tháng) / theo quý: số dòng cố định -> hiện đủ, không giấu tháng/quý trống.
    // Còn lại (theo ngày) mới lọc bớt ngày không phát sinh.
    const fixedRows =
      period === "year" || period === "quarter" || period === "quarterAll";
    const activeRows = breakdown.filter(
      (r) => r.orderCount > 0 || r.revenue > 0 || r.cost > 0,
    );
    const displayRows = fixedRows
      ? breakdown
      : activeRows.length > 0
        ? activeRows
        : breakdown.slice(0, 10);

    const maxRowRev = Math.max(...breakdown.map((r) => r.revenue || 0), 0);

    const totOrders = breakdown.reduce(
      (acc, r) => acc + (r.orderCount || 0),
      0,
    );
    const totDelivered = breakdown.reduce(
      (acc, r) => acc + (r.deliveredCount || 0),
      0,
    );
    const totRev = breakdown.reduce((acc, r) => acc + (r.revenue || 0), 0);
    const totCost = breakdown.reduce((acc, r) => acc + (r.cost || 0), 0);
    const totProfit = Math.max(0, totRev - totCost);
    const totRate =
      totOrders > 0 ? Math.round((totDelivered / totOrders) * 100) : 0;

    table.innerHTML =
      buildRowHeader(
        [
          "Thời gian",
          "Tổng đơn",
          "Đơn hoàn thành",
          "Tỷ lệ giao",
          "Doanh thu bán",
          "Chi phí nhập",
          "Lợi nhuận gộp",
        ],
        "1.3fr 0.8fr 1fr 1fr 1.3fr 1.3fr 1.3fr",
      ) +
      displayRows
        .map((r) => {
          const isPeakRow = maxRowRev > 0 && r.revenue === maxRowRev;
          return `
          <div class="admin-row ${isPeakRow ? "breakdown-row-peak" : ""}" style="grid-template-columns: 1.3fr 0.8fr 1fr 1fr 1.3fr 1.3fr 1.3fr;">
            <strong>${r.periodLabel || r.shortLabel} ${isPeakRow ? '<span class="peak-tag-mini">⭐ Đỉnh điểm</span>' : ""}</strong>
            <span>${r.orderCount} đơn</span>
            <span style="color:var(--admin-green); font-weight:600;">${r.deliveredCount} đơn</span>
            <span><span class="${r.successRate >= 50 ? "status-online" : "status-away"}">${r.successRate}%</span></span>
            <strong style="color:var(--admin-green);">${formatMoney(r.revenue)}</strong>
            <span style="color:#666;">${formatMoney(r.cost)}</span>
            <strong style="color:${r.profit > 0 ? "#10b981" : r.profit < 0 ? "var(--admin-red)" : "#666"};">${formatMoney(r.profit)}</strong>
          </div>
        `;
        })
        .join("") +
      `
        <div class="admin-row breakdown-row-total" style="grid-template-columns: 1.3fr 0.8fr 1fr 1fr 1.3fr 1.3fr 1.3fr; background:rgba(34, 76, 48, 0.05); border-top:2px solid var(--admin-green);">
          <strong style="color:var(--admin-green-dark); font-size:13px;">TỔNG CỘNG</strong>
          <strong>${totOrders} đơn</strong>
          <strong style="color:var(--admin-green);">${totDelivered} đơn</strong>
          <strong><span class="status-online">${totRate}%</span></strong>
          <strong style="color:var(--admin-green); font-size:13px;">${formatMoney(totRev)}</strong>
          <strong style="color:#666;">${formatMoney(totCost)}</strong>
          <strong style="color:${totProfit < 0 ? "var(--admin-red)" : "#10b981"}; font-size:13px;">${formatMoney(totProfit)}</strong>
        </div>
      `;
  }

  function formatCompactMoney(num) {
    const n = Number(num || 0);
    if (n >= 1000000000)
      return (n / 1000000000).toFixed(1).replace(".0", "") + " tỷ";
    if (n >= 1000000) return (n / 1000000).toFixed(1).replace(".0", "") + " tr";
    if (n >= 1000) return Math.round(n / 1000) + " k";
    return n.toLocaleString("vi-VN") + " ₫";
  }

  function renderRevenueBarChart(
    breakdownData,
    period = "month",
    totalRevenue = 0,
  ) {
    const barsBox = document.getElementById("analyticsBars");
    const barTitle = document.getElementById("analyticsBarChartTitle");
    const barSub = document.getElementById("analyticsBarSubtitle");
    const yAxisEl = document.getElementById("analyticsYAxis");
    const xAxisEl = document.getElementById("analyticsXAxis");
    const captionEl = document.getElementById("analyticsChartCaption");
    const peakBadgeEl = document.getElementById("analyticsPeakDayBadge");

    if (!barsBox) return;

    if (barTitle) {
      if (period === "day")
        barTitle.textContent = "Biểu đồ doanh thu theo từng ngày";
      else if (period === "quarterAll")
        barTitle.textContent = "Biểu đồ doanh thu 4 quý trong năm";
      else if (period === "quarter")
        barTitle.textContent = "Biểu đồ doanh thu 3 tháng trong quý";
      else if (period === "year")
        barTitle.textContent = "Biểu đồ doanh thu 12 tháng trong năm";
      else if (period === "quarter")
        barTitle.textContent = "Biểu đồ doanh thu theo quý";
      else barTitle.textContent = "Biểu đồ doanh thu các ngày trong tháng";
    }

    if (captionEl) {
      if (period === "day")
        captionEl.textContent =
          "Trục dọc: Doanh thu (VNĐ) • Trục ngang: Từng ngày";
      else if (period === "quarterAll")
        captionEl.textContent = "Trục dọc: Doanh thu (VNĐ) • Trục ngang: 4 quý";
      else if (period === "quarter")
        captionEl.textContent =
          "Trục dọc: Doanh thu (VNĐ) • Trục ngang: 3 tháng trong quý";
      else if (period === "year")
        captionEl.textContent =
          "Trục dọc: Doanh thu (VNĐ) • Trục ngang: 12 tháng";
      else if (period === "quarter")
        captionEl.textContent =
          "Trục dọc: Doanh thu (VNĐ) • Trục ngang: Quý / tháng trong quý";
      else
        captionEl.textContent =
          "Trục dọc: Doanh thu (VNĐ) • Trục ngang: Ngày trong tháng (mùng 1 đến 31)";
    }

    if (barSub) barSub.textContent = `Tổng: ${formatMoney(totalRevenue)}`;

    let items = [];
    if (Array.isArray(breakdownData)) {
      items = breakdownData;
    } else if (breakdownData && typeof breakdownData === "object") {
      items = Object.entries(breakdownData).map(([k, v]) => ({
        shortLabel: k,
        periodLabel: k,
        revenue: Number(v) || 0,
        orderCount: 0,
        deliveredCount: 0,
      }));
    }

    const revenues = items.map((it) => Number(it.revenue || 0));
    const maxRev = Math.max(...revenues, 0);

    // 1. Tính toán mốc Y-axis (Trục tung)
    if (yAxisEl) {
      if (maxRev <= 0) {
        yAxisEl.innerHTML = `<span>10 tr</span><span>5 tr</span><span>0 ₫</span>`;
      } else {
        const topCeil = Math.ceil(maxRev * 1.15);
        const midVal = Math.round(topCeil / 2);
        yAxisEl.innerHTML = `
          <span>${formatCompactMoney(topCeil)}</span>
          <span>${formatCompactMoney(midVal)}</span>
          <span>0 ₫</span>
        `;
      }
    }

    // 2. Tìm điểm đỉnh cao nhất
    let peakItem = null;
    if (maxRev > 0) {
      peakItem = items.find((it) => Number(it.revenue || 0) === maxRev);
    }
    if (peakBadgeEl) {
      if (peakItem) {
        peakBadgeEl.innerHTML = `🏆 Đỉnh điểm: <strong>${peakItem.periodLabel || peakItem.shortLabel}</strong> (${formatMoney(peakItem.revenue)})`;
        peakBadgeEl.style.display = "inline-block";
      } else {
        peakBadgeEl.style.display = "none";
      }
    }

    if (items.length === 0) {
      barsBox.innerHTML =
        '<div style="color:var(--admin-muted); font-size:12px; margin:auto;">Chưa có dữ liệu giao dịch trong kỳ</div>';
      if (xAxisEl) xAxisEl.innerHTML = "";
      return;
    }

    const scaleMax = maxRev > 0 ? maxRev * 1.15 : 100;
    const totalBars = items.length;

    // 3. Render các cột kèm Tooltip tương tác chi tiết
    barsBox.innerHTML = items
      .map((it, idx) => {
        const num = Number(it.revenue || 0);
        const isPeak = peakItem && peakItem === it && num > 0;
        const hasRevenue = num > 0;
        const pct = hasRevenue
          ? Math.max(10, Math.round((num / scaleMax) * 100))
          : 0;
        const delayMs = Math.min(idx * 22, 360);

        return `
        <div class="bar-col ${hasRevenue ? "has-revenue" : "is-zero"} ${isPeak ? "is-peak" : ""}">
          <div class="bar-fill" style="height: ${pct}%; --bar-h: ${pct}%; --bar-delay: ${delayMs}ms;">
            ${isPeak ? `<span class="bar-value-tag">🏆 ${formatCompactMoney(num)}</span>` : hasRevenue && totalBars <= 14 ? `<span class="bar-value-tag">${formatCompactMoney(num)}</span>` : ""}
          </div>
        </div>
      `;
      })
      .join("");

    // 4. Render nhãn trục hoành X-axis rõ ràng
    if (xAxisEl) {
      xAxisEl.innerHTML = items
        .map((it, idx) => {
          const num = Number(it.revenue || 0);
          const hasRevenue = num > 0;
          let shortX = "";

          if (period === "year" || period === "quarter") {
            shortX = it.shortLabel || `T${idx + 1}`;
          } else if (period === "day") {
            shortX = it.shortLabel || "";
          } else {
            const dayNum =
              it.dayNumber ||
              parseInt(String(it.shortLabel).replace(/\D/g, ""), 10) ||
              idx + 1;
            if (
              hasRevenue ||
              dayNum === 1 ||
              dayNum === 5 ||
              dayNum === 10 ||
              dayNum === 15 ||
              dayNum === 20 ||
              dayNum === 25 ||
              dayNum === 30 ||
              idx === totalBars - 1
            ) {
              shortX = String(dayNum);
            } else {
              shortX = "•";
            }
          }

          return `
          <div class="x-axis-item ${hasRevenue ? "has-revenue" : ""}" title="${it.periodLabel || it.shortLabel}">
            ${shortX}
          </div>
        `;
        })
        .join("");
    }
  }

  function renderTopProducts(topProducts = [], topProductsType = "in_period") {
    const topProdBox = document.getElementById("analyticsTopProducts");
    if (!topProdBox) return;

    if (!topProducts || topProducts.length === 0) {
      topProdBox.innerHTML =
        '<div class="admin-empty">Chưa có sản phẩm bán ra trong khoảng thời gian này</div>';
      return;
    }

    const MEDAL_ICONS = ["🥇", "🥈", "🥉", "4", "5"];

    topProdBox.innerHTML =
      buildRowHeader(
        [
          "Xếp hạng",
          "Tên trang sức / sản phẩm",
          "Số lượng bán ra",
          "Doanh thu tạo ra",
        ],
        "80px 2.2fr 1.2fr 1.3fr",
      ) +
      topProducts
        .map(
          (p, idx) => `
        <div class="admin-row" style="grid-template-columns: 80px 2.2fr 1.2fr 1.3fr;">
          <strong style="font-size:15px;">${MEDAL_ICONS[idx] || idx + 1}</strong>
          <strong>${p.name}</strong>
          <span><span class="product-sold-badge">${p.quantity} chiếc</span></span>
          <strong style="color:var(--admin-green);">${formatMoney(p.revenue)}</strong>
        </div>
      `,
        )
        .join("");
  }

  let analyticsReqSeq = 0;

  // Nhãn "Kỳ lọc" của bộ lọc chung, phản ánh đúng kiểu đang chọn (kể cả khi chưa bấm Lọc dữ liệu)
  function sharedFilterLabel() {
    const val = (id) => document.getElementById(id)?.value || "";
    if (currentAnalyticsPeriod === "quarter") {
      const year = val("analyticsQuarterYearSelect");
      const quarter = val("analyticsQuarterSelect") || "all";
      if (quarter === "all") return `Tất cả các quý năm ${year}`;
      const month = val("analyticsQuarterMonthSelect") || "all";
      return month === "all"
        ? `Quý ${quarter} năm ${year}`
        : `Tháng ${Number(month)} năm ${year}`;
    }
    if (currentAnalyticsPeriod === "year") {
      return `Năm ${val("analyticsYearSelect")}`;
    }
    const year = val("analyticsMonthYearSelect");
    const month = val("analyticsMonthSelect") || "all";
    if (month === "all") return `Tất cả tháng năm ${year}`;
    return `Tháng ${Number(month)} năm ${year}`;
  }

  function renderSharedFilterNotice() {
    const el = document.getElementById("analyticsFilterNotice");
    if (el) el.textContent = `Kỳ lọc: ${sharedFilterLabel()}`;
  }

  async function loadAnalytics(filterParams = {}) {
    if (!permissions.includes("analytics")) return;
    const opts =
      filterParams === true ? { forceRefresh: true } : filterParams || {};
    const reqSeq = ++analyticsReqSeq;
    try {
      initAnalyticsInputs();

      const period = opts.period || currentAnalyticsPeriod || "month";
      currentAnalyticsPeriod = period;

      let q = `?period=${encodeURIComponent(period)}`;
      if (opts.forceRefresh) q += "&refresh=1";
      // "Tất cả" tháng -> /analytics trả 12 tháng của năm; bộ lọc vẫn hiển thị "Theo tháng"
      let renderPeriod = period;
      if (period === "year") {
        const y =
          opts.year ||
          document.getElementById("analyticsYearSelect")?.value ||
          "2026";
        q += `&year=${encodeURIComponent(y)}`;
      } else if (period === "quarter") {
        const yy =
          document.getElementById("analyticsQuarterYearSelect")?.value ||
          String(new Date().getFullYear());
        const qSel = document.getElementById("analyticsQuarterSelect");
        const mSel = document.getElementById("analyticsQuarterMonthSelect");
        const qVal = qSel?.value || "all";
        if (qVal === "all") {
          // Quý = "Tất cả" -> 4 quý của năm
          q = `?period=quarter&year=${encodeURIComponent(yy)}&quarter=all`;
          renderPeriod = "quarterAll";
        } else {
          const qq = Math.min(Math.max(1, Number(qVal) || 1), 4);
          if (mSel && mSel.dataset.quarter !== String(qq)) {
            buildQuarterMonthOptions(mSel, qq, true, false);
          }
          let mm = mSel?.value || "all";
          if (mm !== "all") {
            const mNum = Number(mm);
            if (!mNum || Math.floor((mNum - 1) / 3) + 1 !== qq) {
              buildQuarterMonthOptions(mSel, qq, true, false);
              mm = mSel?.value || "all";
            }
          }
          if (mm === "all") {
            q = `?period=quarter&year=${encodeURIComponent(yy)}&quarter=${encodeURIComponent(qq)}`;
            renderPeriod = "quarter";
          } else {
            q = `?period=month&month=${encodeURIComponent(`${yy}-${String(mm).padStart(2, "0")}`)}`;
            renderPeriod = "month";
          }
        }
      } else {
        const yy =
          document.getElementById("analyticsMonthYearSelect")?.value ||
          String(new Date().getFullYear());
        const mm =
          document.getElementById("analyticsMonthSelect")?.value || "all";
        if (mm === "all") {
          q = `?period=year&year=${encodeURIComponent(yy)}`;
          renderPeriod = "year";
        } else {
          q += `&month=${encodeURIComponent(`${yy}-${String(mm).padStart(2, "0")}`)}`;
        }
      }

      const noticeEl = document.getElementById("analyticsFilterNotice");
      if (noticeEl) noticeEl.textContent = "Đang tải dữ liệu...";

      let data = await api(`/analytics${q}`);
      if (reqSeq !== analyticsReqSeq) return;

      // Tương thích ngược nếu server chưa khởi động lại sau khi cập nhật route period=quarter
      if (
        renderPeriod === "quarter" &&
        (!data.breakdown ||
          !String(data.filterDescription || "").startsWith("Quý"))
      ) {
        const yy =
          Number(
            document.getElementById("analyticsQuarterYearSelect")?.value,
          ) || new Date().getFullYear();
        const qq = Math.min(
          Math.max(
            1,
            Number(document.getElementById("analyticsQuarterSelect")?.value) ||
              1,
          ),
          4,
        );
        const startM = (qq - 1) * 3 + 1;
        const endM = startM + 2;
        const yearData = await api(
          `/analytics?period=year&year=${encodeURIComponent(yy)}`,
        );
        if (reqSeq !== analyticsReqSeq) return;
        const qRows = (yearData.breakdown || [])
          .filter((r) => r.monthNumber >= startM && r.monthNumber <= endM)
          .map((r) => ({
            ...r,
            shortLabel: `Tháng ${r.monthNumber}`,
          }));
        const totRev = qRows.reduce((s, r) => s + (Number(r.revenue) || 0), 0);
        const totCost = qRows.reduce((s, r) => s + (Number(r.cost) || 0), 0);
        const totProfit = Math.max(0, totRev - totCost);
        const totOrders = qRows.reduce(
          (s, r) => s + (Number(r.orderCount) || 0),
          0,
        );
        const compOrders = qRows.reduce(
          (s, r) => s + (Number(r.deliveredCount) || 0),
          0,
        );
        data = {
          ...yearData,
          period: "quarter",
          filterDescription: `Quý ${qq}/${yy} (Tháng ${startM}–${endM})`,
          breakdown: qRows,
          summary: {
            totalRevenue: totRev,
            totalCost: totCost,
            estimatedProfit: totProfit,
            profitMargin:
              totRev > 0 ? Math.round((totProfit / totRev) * 100) : 0,
            completedOrders: compOrders,
            totalOrders: totOrders,
            successRate:
              totOrders > 0 ? Math.round((compOrders / totOrders) * 100) : 0,
          },
        };
      }

      state.analytics = data;

      const sum = data.summary || {};
      const elRev = document.getElementById("analyticsTotalRevenue");
      const elCost = document.getElementById("analyticsTotalCost");
      const elProfit = document.getElementById("analyticsEstimatedProfit");
      const elComp = document.getElementById("analyticsCompletedOrders");
      const elProfitMargin = document.getElementById("analyticsProfitMargin");
      const elOrderRate = document.getElementById("analyticsOrderRate");

      if (elRev) elRev.textContent = formatMoney(sum.totalRevenue);
      if (elCost) elCost.textContent = formatMoney(sum.totalCost);
      if (elProfit) elProfit.textContent = formatMoney(sum.estimatedProfit);
      if (elComp)
        elComp.textContent = (sum.completedOrders || 0).toLocaleString("vi-VN");

      if (elProfitMargin) {
        elProfitMargin.textContent = `Tỉ suất lợi nhuận: ${sum.profitMargin || 0}%`;
      }
      if (elOrderRate) {
        elOrderRate.textContent = `Tổng đơn: ${sum.totalOrders || 0} (Đạt ${sum.successRate || 0}%)`;
      }

      renderSharedFilterNotice();

      // Render biểu đồ cột doanh thu
      renderRevenueBarChart(
        data.breakdown || data.revenueByPeriod || {},
        renderPeriod,
        sum.totalRevenue,
      );

      // Render biểu đồ tròn tỷ lệ trạng thái đơn hàng
      renderDonutChart(data.statusCounts);

      // Render bảng số liệu chi tiết
      renderBreakdownTable(data.breakdown, renderPeriod);

      // Render top sản phẩm bán chạy
      renderTopProducts(data.topProducts, data.topProductsType);
    } catch (err) {
      console.error("Lỗi tải thống kê:", err);
      toast("Lỗi tải thống kê: " + err.message, "error");
    }
  }

  // ---------- XUẤT EXCEL: định dạng chung cho cả 8 sheet ----------
  const XL_BRAND = "FF1B382B";
  const XL_BORDER = "FFD9D2C0";

  // Mọi sheet cùng khung: dòng 1 tiêu đề, dòng 2 kỳ lọc, dòng 3 trống, dòng 4 header.
  // shortcut: chưa khoá dòng tiêu đề / chỉnh khổ in (SheetJS không hỗ trợ) - nâng cấp nếu cần in đẹp hơn.
  function styledSheet(rows, { widths, numFmt = () => "", totalRow = -1 }) {
    const headerRow = 3;
    const ws = XLSX.utils.aoa_to_sheet(rows);
    const lastCol = widths.length - 1;
    const edge = { style: "thin", color: { rgb: XL_BORDER } };
    const border = { top: edge, bottom: edge, left: edge, right: edge };
    const cellAt = (r, c) => {
      const addr = XLSX.utils.encode_cell({ r, c });
      return ws[addr] || (ws[addr] = { t: "s", v: "" });
    };

    // Tiêu đề + kỳ lọc: gộp hết chiều ngang, nền xanh thương hiệu
    [0, 1].forEach((r) => {
      for (let c = 0; c <= lastCol; c++) {
        cellAt(r, c).s = {
          font:
            r === 0
              ? { bold: true, sz: 15, color: { rgb: "FFFFFFFF" } }
              : { sz: 10, color: { rgb: "FFD8D2BF" } },
          fill: { patternType: "solid", fgColor: { rgb: XL_BRAND } },
          alignment: {
            horizontal: r === 0 ? "center" : "left",
            vertical: "center",
          },
        };
      }
      ws["!merges"] = (ws["!merges"] || []).concat([
        { s: { r, c: 0 }, e: { r, c: lastCol } },
      ]);
    });

    // Header bảng: nền kem, chữ đậm, kẻ ô
    for (let c = 0; c <= lastCol; c++) {
      cellAt(headerRow, c).s = {
        font: { bold: true, color: { rgb: XL_BRAND } },
        fill: { patternType: "solid", fgColor: { rgb: "FFEFE7D2" } },
        alignment: { horizontal: "center", vertical: "center", wrapText: true },
        border,
      };
    }

    // Dữ liệu: kẻ ô, sọc xen kẽ, số căn phải và đúng định dạng
    for (let r = headerRow + 1; r < rows.length; r++) {
      const isTotal = r === totalRow;
      for (let c = 0; c <= lastCol; c++) {
        const fmt = numFmt(r, c);
        const cell = cellAt(r, c);
        cell.s = {
          font: isTotal ? { bold: true } : {},
          fill: {
            patternType: "solid",
            fgColor: {
              rgb: isTotal ? "FFF0F7F1" : r % 2 ? "FFFAF8F2" : "FFFFFFFF",
            },
          },
          alignment: { horizontal: fmt ? "right" : "left", vertical: "center" },
          border,
          ...(fmt ? { numFmt: fmt } : {}),
        };
      }
    }

    ws["!cols"] = widths.map((w) => ({ wch: w }));
    ws["!rows"] = rows.map((_, r) => ({
      hpt: r === 0 ? 26 : r === 1 ? 20 : r === headerRow ? 30 : 18,
    }));
    ws["!margins"] = {
      left: 0.5,
      right: 0.5,
      top: 0.6,
      bottom: 0.6,
      header: 0.3,
      footer: 0.3,
    };

    // Bộ lọc trên header, không gồm dòng tổng cộng / dòng trống
    let lastData = totalRow > headerRow ? totalRow : rows.length;
    while (
      lastData > headerRow + 1 &&
      !(rows[lastData - 1] || []).some((v) => v !== "" && v != null)
    )
      lastData--;
    if (lastData > headerRow + 1) {
      ws["!autofilter"] = {
        ref: `A${headerRow + 1}:${XLSX.utils.encode_col(lastCol)}${lastData}`,
      };
    }

    return ws;
  }

  function exportAnalyticsToExcel() {
    if (!state.analytics) {
      toast(
        "Chưa có dữ liệu thống kê để xuất file. Vui lòng thử lại!",
        "error",
      );
      return;
    }

    if (typeof XLSX === "undefined") {
      toast("Thư viện Excel đang tải, vui lòng thử lại sau giây lát!", "error");
      return;
    }

    const {
      summary = {},
      breakdown = [],
      statusCounts = {},
      topProducts = [],
      filterDescription = "",
      period = "month",
    } = state.analytics;
    const wb = XLSX.utils.book_new();

    // 1. SHEET 1: TỔNG QUAN & KPIS
    const kpiRows = [
      ["BÁO CÁO KINH DOANH & TỔNG QUAN CHỈ SỐ (JEWELS LUXURY)"],
      [
        `Khoảng thời gian: ${filterDescription || `Kỳ lọc: ${period}`}  •  Xuất lúc: ${new Date().toLocaleString("vi-VN")}`,
      ],
      [],
      ["CHỈ SỐ TÀI CHÍNH & HOẠT ĐỘNG", "GIÁ TRỊ", "ĐƠN VỊ TÍNH", "GHI CHÚ"],
      [
        "1. Tổng doanh thu bán hàng",
        Number(summary.totalRevenue || 0),
        "VNĐ",
        "Tính từ các hóa đơn hợp lệ trong kỳ",
      ],
      [
        "2. Chi phí nhập kho",
        Number(summary.totalCost || 0),
        "VNĐ",
        "Tổng giá trị phiếu nhập kho",
      ],
      [
        "3. Lợi nhuận gộp ước tính",
        Number(summary.estimatedProfit || 0),
        "VNĐ",
        "Doanh thu trừ Chi phí nhập",
      ],
      [
        "4. Tỉ suất lợi nhuận gộp",
        Number(summary.profitMargin || 0) / 100,
        "%",
        "Tỷ lệ lợi nhuận / Doanh thu",
      ],
      [
        "5. Đơn hàng giao thành công",
        Number(summary.completedOrders || 0),
        "Đơn",
        "Đơn có trạng thái delivered",
      ],
      [
        "6. Đơn hàng bị hủy",
        Number(summary.cancelledOrders || 0),
        "Đơn",
        "Đơn có trạng thái cancelled",
      ],
      [
        "7. Tổng số đơn hàng phát sinh",
        Number(summary.totalOrders || 0),
        "Đơn",
        "Tổng đơn phát sinh trong kỳ",
      ],
      [
        "8. Tỷ lệ hoàn thành đơn hàng",
        Number(summary.successRate || 0) / 100,
        "%",
        "Đơn giao thành công / Tổng đơn",
      ],
    ];
    const wsKpi = styledSheet(kpiRows, {
      widths: [36, 18, 14, 42],
      numFmt: (r, c) =>
        c === 1 ? ([7, 11].includes(r) ? "0.0%" : "#,##0") : "",
    });
    XLSX.utils.book_append_sheet(wb, wsKpi, "TongQuan_KPI");

    // 2. SHEET 2: DOANH THU & CHI PHÍ CHI TIẾT THEO THỜI GIAN
    const detailHeaders = [
      "Thời gian",
      "Số đơn phát sinh",
      "Đơn giao thành công",
      "Tỷ lệ hoàn thành (%)",
      "Doanh thu bán hàng (VNĐ)",
      "Chi phí nhập kho (VNĐ)",
      "Lợi nhuận gộp (VNĐ)",
    ];
    const detailRows = [
      ["BẢNG SỐ LIỆU CHI TIẾT DOANH THU & CHI PHÍ THEO THỜI GIAN"],
      [`Khoảng thời gian: ${filterDescription || period}`],
      [],
      detailHeaders,
    ];

    let totOrders = 0;
    let totDelivered = 0;
    let totRev = 0;
    let totCost = 0;
    let totProfit = 0;

    (breakdown || []).forEach((r) => {
      totOrders += Number(r.orderCount || 0);
      totDelivered += Number(r.deliveredCount || 0);
      totRev += Number(r.revenue || 0);
      totCost += Number(r.cost || 0);
      totProfit += Number(r.profit || 0);

      detailRows.push([
        r.periodLabel || r.shortLabel,
        Number(r.orderCount || 0),
        Number(r.deliveredCount || 0),
        Number(r.successRate || 0),
        Number(r.revenue || 0),
        Number(r.cost || 0),
        Number(r.profit || 0),
      ]);
    });

    const overallRate =
      totOrders > 0 ? Math.round((totDelivered / totOrders) * 100) : 0;
    detailRows.push([]);
    detailRows.push([
      "TỔNG CỘNG",
      totOrders,
      totDelivered,
      overallRate,
      totRev,
      totCost,
      totProfit,
    ]);

    const wsDetail = styledSheet(detailRows, {
      widths: [22, 18, 20, 20, 25, 22, 22],
      numFmt: (r, c) => (c === 0 ? "" : c === 3 ? '0.0"%"' : "#,##0"),
      totalRow: detailRows.length - 1,
    });
    XLSX.utils.book_append_sheet(wb, wsDetail, "DoanhThu_ChiTiet");

    // 3. SHEET 3: TOP SẢN PHẨM BÁN CHẠY
    const prodRows = [
      ["TOP SẢN PHẨM TRANG SỨC BÁN CHẠY NHẤT"],
      [`Khoảng thời gian: ${filterDescription || period}`],
      [],
      [
        "Xếp hạng",
        "Tên trang sức / sản phẩm",
        "Số lượng bán ra (chiếc)",
        "Doanh thu tạo ra (VNĐ)",
      ],
    ];
    (topProducts || []).forEach((p, idx) => {
      prodRows.push([
        `#${idx + 1}`,
        p.name,
        Number(p.quantity || 0),
        Number(p.revenue || 0),
      ]);
    });
    const wsProd = styledSheet(prodRows, {
      widths: [12, 42, 24, 26],
      numFmt: (_r, c) => (c >= 2 ? "#,##0" : ""),
    });
    XLSX.utils.book_append_sheet(wb, wsProd, "Top_SanPham");

    // 4. SHEET 4: CƠ CẤU TRẠNG THÁI ĐƠN HÀNG
    const STATUS_LABELS = {
      delivered: "Đã giao thành công",
      processing: "Đã xác nhận",
      shipped: "Đang giao hàng",
      pending: "Đang chờ duyệt",
      cancelled: "Đã hủy",
      returned: "Đã hoàn hàng",
    };
    const totalStatusOrders = Object.values(statusCounts).reduce(
      (a, b) => a + Number(b || 0),
      0,
    );
    const statusRows = [
      ["CƠ CẤU TRẠNG THÁI ĐƠN HÀNG"],
      [`Tổng số đơn hàng: ${totalStatusOrders}`],
      [],
      ["Mã trạng thái", "Tên trạng thái", "Số lượng đơn", "Tỷ lệ phân bổ (%)"],
    ];
    Object.entries(statusCounts).forEach(([k, v]) => {
      const c = Number(v || 0);
      const pct =
        totalStatusOrders > 0
          ? Math.round((c / totalStatusOrders) * 1000) / 10
          : 0;
      statusRows.push([k, STATUS_LABELS[k] || k, c, pct]);
    });
    const wsStatus = styledSheet(statusRows, {
      widths: [18, 28, 16, 20],
      numFmt: (_r, c) => (c === 2 ? "#,##0" : c === 3 ? '0.0"%"' : ""),
    });
    XLSX.utils.book_append_sheet(wb, wsStatus, "TrangThai_DonHang");

    // 5-8. SHEETS BÁO CÁO TỔNG HỢP (cùng bộ lọc với các bảng đang hiển thị)
    if (state.reports) {
      const tables = reportTableData();
      ["sum", "prod", "emp", "cust"].forEach((key) => {
        const t = tables[key];
        const aoa = [
          [t.title.toUpperCase()],
          [t.label ? `Kỳ lọc: ${t.label}` : ""],
          [],
          t.headers,
          ...t.rows,
        ];
        if (t.foot) aoa.push(t.foot);
        const ws = styledSheet(aoa, {
          widths: [36, ...t.headers.slice(1).map(() => 16)],
          numFmt: (_r, c) => (c === 0 ? "" : "#,##0"),
          totalRow: t.foot ? aoa.length - 1 : -1,
        });
        XLSX.utils.book_append_sheet(wb, ws, t.sheetName);
      });
    }

    // Đặt tên file xuất
    const now = new Date();
    const dateStamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}_${String(now.getHours()).padStart(2, "0")}${String(now.getMinutes()).padStart(2, "0")}`;
    const cleanPeriod = (filterDescription || period)
      .replace(/[^a-zA-Z0-9_À-ỹ]/g, "_")
      .replace(/_+/g, "_");
    const fileName = `Bao_Cao_Kinh_Doanh_Jewels_${cleanPeriod}_${dateStamp}.xlsx`;

    // Tải file trực tiếp
    XLSX.writeFile(wb, fileName);
    toast("Đã xuất file Excel (.xlsx) thành công!", "success");
  }

  window.exportAnalyticsToExcel = exportAnalyticsToExcel;

  // ---------- BÁO CÁO TỔNG HỢP (thu-chi, sản phẩm, nhân viên, khách hàng theo kỳ đang lọc) ----------
  const esc = (s) =>
    String(s ?? "").replace(
      /[&<>"]/g,
      (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
    );

  function sumCol(arr = []) {
    return arr.reduce((a, v) => a + (Number(v) || 0), 0);
  }

  // opts.clickable: bấm dòng để lọc biểu đồ; opts.selectedKey: dòng đang được chọn
  function renderReportTable(
    containerId,
    columns,
    rows,
    totalRow = null,
    opts = {},
  ) {
    const {
      clickable = false,
      selectedKey = null,
      compactFirstWidth = null,
      compactFirstTrack = null,
    } = opts;
    const box = document.getElementById(containerId);
    if (!box) return;
    if (!rows || rows.length === 0) {
      box.innerHTML =
        '<div class="admin-empty">Chưa có dữ liệu trong khoảng thời gian này</div>';
      return;
    }

    const numCols = columns.length - 1;
    const isCompactFit = Boolean(compactFirstWidth) && numCols <= 5;
    let rowStyle;
    if (isCompactFit) {
      const firstTrack =
        compactFirstTrack || `minmax(${compactFirstWidth}px, 0.9fr)`;
      const gridCols = `${firstTrack} repeat(${numCols}, minmax(0, 1fr))`;
      rowStyle = `grid-template-columns: ${gridCols}; min-width: 0; width: 100%; gap: 8px; padding-left: 12px; padding-right: 12px;`;
    } else {
      const firstW = compactFirstWidth || 220;
      const colW = numCols > 6 ? 130 : 110;
      const gridCols = `minmax(${firstW}px, ${compactFirstWidth ? "1.15fr" : "2fr"}) repeat(${numCols}, minmax(${colW}px, 1fr))`;
      const minW = firstW + numCols * colW + numCols * 12 + 28;
      rowStyle = `grid-template-columns: ${gridCols}; min-width: ${minW}px;`;
    }

    const firstStyle =
      "min-width: 0; white-space: normal; overflow-wrap: break-word; line-height: 1.35;";
    const numStyle = isCompactFit
      ? "min-width: 0; white-space: nowrap; font-size: 12.5px; text-align: right;"
      : "min-width: 0; white-space: nowrap;";

    const headerHtml = `
    <div class="admin-row admin-row-header header-row" style="${rowStyle}">
      ${columns.map((c, i) => `<strong style="${i === 0 ? firstStyle : numStyle}">${esc(c)}</strong>`).join("")}
    </div>`;

    const rowHtml = (cells, isTotal) => {
      const key = String(cells[0] ?? "");
      const selectable = clickable && !isTotal;
      const isSelected = selectable && key === selectedKey;
      const cls = `admin-row${isTotal ? " admin-row-header" : ""}${selectable ? " clickable-row" : ""}${isSelected ? " selected-row" : ""}`;
      const attrs = selectable
        ? ` data-report-key="${esc(key)}" role="button" tabindex="0" aria-pressed="${isSelected}" title="Bấm để lọc biểu đồ theo dòng này"`
        : "";
      return (
        `<div class="${cls}" style="${rowStyle}"${attrs}>` +
        cells
          .map((cell, idx) => {
            if (idx === 0)
              return `<strong style="${firstStyle}" title="${esc(cell)}">${esc(cell)}</strong>`;
            // Số âm (lỗ) tô đỏ; dòng tổng giữ màu xanh thương hiệu khi dương
            const negative = String(cell).trim().startsWith("-");
            const color = negative
              ? "var(--admin-red)"
              : isTotal
                ? "var(--admin-green)"
                : "";
            return `<strong style="${numStyle}${color ? ` color: ${color};` : ""}">${esc(cell)}</strong>`;
          })
          .join("") +
        `</div>`
      );
    };

    box.innerHTML =
      headerHtml +
      rows.map((r) => rowHtml(r, false)).join("") +
      (totalRow ? rowHtml(totalRow, true) : "");
  }

  // Dòng đang chọn ở 2 bảng Thống kê & Báo cáo (null = hiển thị tất cả)
  const reportSelection = { sum: null, prod: null };

  // Dữ liệu nguồn cho 2 biểu đồ (dùng chung cho vẽ cả bảng và vẽ lại riêng biểu đồ)
  const reportSummaryData = () =>
    state.reports?.filteredSummary ||
    state.reports?.quarterlySummary || {
      revenue: [0, 0, 0, 0],
      cost: [0, 0, 0, 0],
      profit: [0, 0, 0, 0],
    };
  const reportProductData = () =>
    state.reports?.filteredProducts ||
    state.reports?.productQuarters || { rows: [] };

  // 4 bảng báo cáo theo đúng bộ lọc đang hiển thị (dùng chung cho Excel & bản in)
  function reportTableData() {
    const r = state.reports || {};
    const sum = reportSummaryData();
    const prod = reportProductData();
    const emp = r.filteredEmployeeYears;
    const cust = r.filteredCustomerQuarters;

    const sumBuckets = sum.buckets || QUARTER_LABELS;
    const prodBuckets = prod.buckets || QUARTER_LABELS;
    const empBuckets =
      emp?.buckets || (r.employeeYears?.years || []).map((y) => `Năm ${y}`);
    const custBuckets = cust?.buckets || QUARTER_LABELS;

    // Dữ liệu cũ (chưa có buckets) luôn xếp theo 4 quý của năm
    const oldQuarterVals = (row) =>
      QUARTER_LABELS.map((_, i) => Number(row?.[`q${i + 1}`] || 0));
    const rowOf = (row, hasBuckets) => {
      const vals = (hasBuckets ? row?.values || [] : oldQuarterVals(row)).map(
        (v) => Number(v) || 0,
      );
      return [row.name, ...vals, sumCol(vals)];
    };
    const footOf = (rows, buckets) =>
      rows.length
        ? [
            "Tổng cộng",
            ...buckets.map((_, i) => sumCol(rows.map((row) => row[i + 1]))),
            sumCol(rows.map((row) => row[row.length - 1])),
          ]
        : null;

    const unitWord = (unit) =>
      unit === "year" ? "năm" : unit === "quarter" ? "quý" : "tháng";
    const section = (sheetName, title, label, buckets, rows, withFoot) => ({
      sheetName,
      title,
      label: label || "",
      headers: ["Hạng mục", ...buckets, "Tổng cộng"],
      rows,
      foot: withFoot === false ? null : footOf(rows, buckets),
    });

    return {
      sum: section(
        "Thu_Chi_LoiNhuan",
        "Tổng thu / tổng chi / lợi nhuận",
        sum.label,
        sumBuckets,
        [
          ["Tổng thu", ...sum.revenue.map(Number), sumCol(sum.revenue)],
          ["Tổng chi", ...sum.cost.map(Number), sumCol(sum.cost)],
          ["Lợi nhuận", ...sum.profit.map(Number), sumCol(sum.profit)],
        ],
        false,
      ),
      prod: section(
        "SanPham",
        "Tổng hóa đơn theo sản phẩm",
        prod.label,
        prodBuckets,
        (prod.rows || []).map((row) => rowOf(row, Boolean(prod.buckets))),
      ),
      emp: section(
        "NhanVien",
        `Tổng hóa đơn theo nhân viên × ${unitWord(emp ? emp.unit : "year")}`,
        emp?.label,
        empBuckets,
        emp
          ? (emp.rows || []).map((row) => rowOf(row, true))
          : (r.employeeYears?.rows || []).map((row) => {
              const vals = empBuckets.map((_, i) =>
                Number(row.values?.[(r.employeeYears.years || [])[i]] || 0),
              );
              return [row.name, ...vals, sumCol(vals)];
            }),
      ),
      cust: section(
        "KhachHang",
        `Tổng hóa đơn theo khách hàng × ${unitWord(cust ? cust.unit : "quarter")}`,
        cust?.label,
        custBuckets,
        cust
          ? (cust.rows || []).map((row) => rowOf(row, true))
          : (r.customerQuarters?.rows || []).map((row) => rowOf(row, false)),
      ),
    };
  }

  function updateReportChartTitles() {
    const sumChartTitle = document.getElementById("sumChartTitle");
    if (sumChartTitle) {
      sumChartTitle.textContent = reportSelection.sum
        ? `Biểu đồ ${reportSelection.sum.toLowerCase()} theo kỳ`
        : "Biểu đồ thu – chi – lợi nhuận theo quý";
    }
    const prodChartTitle = document.getElementById("prodChartTitle");
    if (prodChartTitle) {
      prodChartTitle.textContent = reportSelection.prod
        ? `Biểu đồ hóa đơn: ${reportSelection.prod}`
        : "Biểu đồ hóa đơn theo sản phẩm × quý";
    }
  }

  function renderReports() {
    const r = state.reports;
    if (!r) return;

    // A. Tổng thu / tổng chi / lợi nhuận (bộ lọc pill riêng) - trục thời gian theo bộ lọc
    const qs = reportSummaryData();
    const qsBuckets = qs.buckets || ["Quý 1", "Quý 2", "Quý 3", "Quý 4"];
    const sumLabel = document.getElementById("sumFilterLabel");
    if (sumLabel) sumLabel.textContent = qs.label ? `Kỳ lọc: ${qs.label}` : "";
    const qsRows = [
      [
        "Tổng thu",
        ...qs.revenue.map((v) => formatMoney(v)),
        formatMoney(sumCol(qs.revenue)),
      ],
      [
        "Tổng chi",
        ...qs.cost.map((v) => formatMoney(v)),
        formatMoney(sumCol(qs.cost)),
      ],
      [
        "Lợi nhuận",
        ...qs.profit.map((v) => formatMoney(v)),
        formatMoney(sumCol(qs.profit)),
      ],
    ];
    // Dòng đang chọn ở bảng thu-chi (null = vẽ cả 3 cột như cũ)
    const sumSel = qsRows.some((row) => row[0] === reportSelection.sum)
      ? reportSelection.sum
      : null;
    reportSelection.sum = sumSel;
    renderReportTable(
      "reportQuarterlySummary",
      ["", ...qsBuckets, "Tổng cộng"],
      qsRows,
      null,
      {
        clickable: true,
        selectedKey: sumSel,
        compactFirstWidth: 76,
        compactFirstTrack: "minmax(76px, 0.72fr)",
      },
    );

    // B. Tổng hóa đơn theo sản phẩm (bộ lọc pill riêng) - tối đa 5 dòng
    const fp = reportProductData();
    const fpBuckets = fp.buckets || ["Quý 1", "Quý 2", "Quý 3", "Quý 4"];
    const fpRowVals = (row) =>
      fp.buckets
        ? row.values || []
        : [1, 2, 3, 4].map((i) => row[`q${i}`] || 0);
    const prodLabel = document.getElementById("prodFilterLabel");
    if (prodLabel)
      prodLabel.textContent = fp.label ? `Kỳ lọc: ${fp.label}` : "";
    const pRows = (fp.rows || [])
      .slice(0, 5)
      .map((row) => [
        row.name,
        ...fpRowVals(row).map((v) => formatMoney(v)),
        formatMoney(row.total || 0),
      ]);
    const pTotal = [
      "Tổng cộng",
      ...fpBuckets.map((_, i) =>
        formatMoney(
          sumCol((fp.rows || []).map((row) => fpRowVals(row)[i] || 0)),
        ),
      ),
      formatMoney(sumCol((fp.rows || []).map((row) => row.total || 0))),
    ];
    // Dòng sản phẩm đang chọn (bỏ chọn nếu sản phẩm không còn trong kỳ lọc hiện tại)
    const prodSel = (fp.rows || []).some(
      (row) => row.name === reportSelection.prod,
    )
      ? reportSelection.prod
      : null;
    reportSelection.prod = prodSel;
    renderReportTable(
      "reportProductQuarters",
      ["", ...fpBuckets, "Tổng cộng"],
      pRows,
      pTotal,
      {
        clickable: true,
        selectedKey: prodSel,
        compactFirstWidth: 115,
        compactFirstTrack: "minmax(115px, 1.15fr)",
      },
    );

    // C. Tổng hóa đơn theo nhân viên (bộ lọc chung) - tối đa 5 dòng
    const fe = r.filteredEmployeeYears || { buckets: QUARTER_LABELS, rows: [] };
    const feBuckets = fe.buckets || QUARTER_LABELS;
    const bucketUnit =
      fe.unit === "year"
        ? "× năm"
        : fe.unit === "quarter"
          ? "× quý"
          : "× tháng";
    const empTitle = document.getElementById("reportEmployeeTitle");
    if (empTitle)
      empTitle.textContent = `Tổng hóa đơn theo nhân viên ${bucketUnit}`;
    const feRows = (fe.rows || [])
      .slice(0, 5)
      .map((row) => [
        row.name,
        ...(row.values || []).map((v) => formatMoney(v)),
        formatMoney(row.total || 0),
      ]);
    const feTotal = [
      "Tổng cộng",
      ...feBuckets.map((_, i) =>
        formatMoney(sumCol((fe.rows || []).map((row) => row.values?.[i] || 0))),
      ),
      formatMoney(sumCol((fe.rows || []).map((row) => row.total || 0))),
    ];
    renderReportTable(
      "reportEmployeeYears",
      ["", ...feBuckets, "Tổng cộng"],
      feRows,
      feTotal,
    );

    // D. Tổng hóa đơn theo khách hàng (bộ lọc chung) - tối đa 5 dòng
    const fc = r.filteredCustomerQuarters || {
      buckets: QUARTER_LABELS,
      rows: [],
    };
    const fcBuckets = fc.buckets || QUARTER_LABELS;
    const custTitle = document.getElementById("reportCustomerTitle");
    if (custTitle)
      custTitle.textContent = `Tổng hóa đơn theo khách hàng ${fc.unit === "year" ? "× năm" : fc.unit === "quarter" ? "× quý" : "× tháng"}`;
    const fcRows = (fc.rows || [])
      .slice(0, 5)
      .map((row) => [
        row.name,
        ...(row.values || []).map((v) => formatMoney(v)),
        formatMoney(row.total || 0),
      ]);
    const fcTotal = [
      "Tổng cộng",
      ...fcBuckets.map((_, i) =>
        formatMoney(sumCol((fc.rows || []).map((row) => row.values?.[i] || 0))),
      ),
      formatMoney(sumCol((fc.rows || []).map((row) => row.total || 0))),
    ];
    renderReportTable(
      "reportCustomerQuarters",
      ["", ...fcBuckets, "Tổng cộng"],
      fcRows,
      fcTotal,
    );

    // Hai biểu đồ cột cho 2 bảng trên (theo đúng dữ liệu bảng + bộ lọc đang chọn)
    updateReportChartTitles();
    renderQuarterSummaryChart(qs, sumSel);
    renderQuarterProductsChart(fp, prodSel);
  }

  const QUARTER_LABELS = ["Quý 1", "Quý 2", "Quý 3", "Quý 4"];

  // Trục dọc dùng chung cho 2 biểu đồ (3 mốc: đỉnh / giữa / 0)
  function renderChartYAxis(yAxisId, maxVal) {
    const yAxisEl = document.getElementById(yAxisId);
    if (!yAxisEl) return 100;
    if (maxVal <= 0) {
      yAxisEl.innerHTML = `<span>10 tr</span><span>5 tr</span><span>0 ₫</span>`;
    } else {
      const topCeil = Math.ceil(maxVal * 1.15);
      yAxisEl.innerHTML = `
        <span>${formatCompactMoney(topCeil)}</span>
        <span>${formatCompactMoney(Math.round(topCeil / 2))}</span>
        <span>0 ₫</span>
      `;
    }
    return maxVal > 0 ? maxVal * 1.15 : 100;
  }

  // Nhãn trục ngang gọn cho cột tháng: "Tháng 1" -> "T1" (đủ 12 cột không bị cắt "Th...")
  const axisBucketLabel = (label) => {
    const m = /^Tháng\s+(\d+)$/.exec(String(label));
    return m ? `T${m[1]}` : label;
  };

  // Biểu đồ 1: mỗi mốc thời gian một nhóm 3 cột (tổng thu / tổng chi / lợi nhuận)
  // selected: tên dòng đang chọn trong bảng -> chỉ vẽ cột của dòng đó
  function renderQuarterSummaryChart(qs, selected = null) {
    const barsBox = document.getElementById("sumChartBars");
    if (!barsBox) return;
    const buckets = qs?.buckets || QUARTER_LABELS;
    const revenue = qs?.revenue || buckets.map(() => 0);
    const cost = qs?.cost || buckets.map(() => 0);
    const profit = qs?.profit || buckets.map(() => 0);
    const allSeries = [
      { key: "g-rev", name: "Tổng thu", vals: revenue },
      { key: "g-cost", name: "Tổng chi", vals: cost },
      { key: "g-profit", name: "Lợi nhuận", vals: profit },
    ];
    const series = selected
      ? allSeries.filter((s) => s.name === selected)
      : allSeries;
    const maxVal = Math.max(...series.flatMap((s) => s.vals), 0);
    const scaleMax = renderChartYAxis("sumChartYAxis", maxVal);
    // Cột âm (lỗ) không vẽ; số thực vẫn hiện trong tooltip
    const barPct = (v) => {
      const n = Number(v) || 0;
      return n > 0 ? Math.max(2, Math.round((n / scaleMax) * 100)) : 0;
    };

    barsBox.innerHTML = buckets
      .map(
        (ql, i) => `
      <div class="bar-col has-revenue">
        <div class="grp-bars">
          ${series
            .map((s, sIdx) => {
              const pct = barPct(s.vals[i]);
              const delayMs = Math.min(i * 36 + sIdx * 18, 420);
              return `<div class="grp-bar ${s.key}" style="height:${pct}%; --bar-h:${pct}%; --bar-delay:${delayMs}ms;"></div>`;
            })
            .join("")}
        </div>
      </div>
    `,
      )
      .join("");

    const xAxisEl = document.getElementById("sumChartXAxis");
    if (xAxisEl) {
      xAxisEl.innerHTML = buckets
        .map(
          (ql) =>
            `<div class="x-axis-item has-revenue">${axisBucketLabel(ql)}</div>`,
        )
        .join("");
    }

    const legendEl = document.getElementById("sumChartLegend");
    if (legendEl) {
      legendEl.innerHTML = series
        .map((s) => {
          const total = (s.vals || []).reduce(
            (acc, v) => acc + (Number(v) || 0),
            0,
          );
          return `
          <span class="report-legend-item">
            <span class="report-legend-swatch ${s.key}"></span>
            <span>${s.name}:</span>
            <strong class="report-legend-val">${formatMoney(total)}</strong>
          </span>
        `;
        })
        .join("");
    }
  }

  // Màu cột theo hạng top 1..5 trong biểu đồ sản phẩm × quý (tương phản rõ ràng để dễ đối chiếu chú thích)
  const PROD_TOP_COLORS = [
    "#1e4fa3",
    "#0f766e",
    "#7c4da3",
    "#b17218",
    "#a8385d",
  ];

  // Biểu đồ 2: "Theo quý" luôn vẽ top 5 sản phẩm của (từng) quý đang xem,
  // kể cả khi bảng chỉ lọc 1 quý hoặc 1 tháng trong quý.
  // Các chế độ khác: mỗi mốc thời gian một cột doanh thu.
  // selected: tên sản phẩm đang chọn trong bảng -> chỉ vẽ doanh thu của sản phẩm đó
  function renderQuarterProductsChart(fp, selected = null) {
    const barsBox = document.getElementById("prodChartBars");
    if (!barsBox) return;
    const yearRows = state.reports?.prodChartQuarters?.rows;
    const quarterMode = fp?.mode === "quarter" && Array.isArray(yearRows);

    let buckets;
    let rows;
    let rowVals;
    if (quarterMode) {
      const monthNum = Math.round(
        Number(document.getElementById("prodQuarterMonthSelect")?.value),
      );
      if (monthNum >= 1 && monthNum <= 12) {
        // Chọn 1 tháng trong quý -> top 5 của tháng đó
        buckets = fp?.buckets || [`Tháng ${monthNum}`];
        rows = fp?.rows || [];
        rowVals = (r) => [Number((r.values || [])[0]) || 0];
      } else {
        // "Tất cả" -> 4 quý; chọn quý -> chỉ quý đó
        const qNum = Math.round(
          Number(document.getElementById("prodQuarterSelect")?.value),
        );
        const qIdx = qNum >= 1 && qNum <= 4 ? [qNum - 1] : [0, 1, 2, 3];
        buckets = qIdx.map((i) => QUARTER_LABELS[i]);
        rows = yearRows;
        rowVals = (r) => qIdx.map((i) => Number(r[`q${i + 1}`]) || 0);
      }
    } else {
      buckets = fp?.buckets || QUARTER_LABELS;
      rows = fp?.rows || [];
      rowVals = (r) =>
        fp?.buckets ? r.values || [] : [1, 2, 3, 4].map((i) => r[`q${i}`] || 0);
    }
    const selectedRow = selected ? rows.find((r) => r.name === selected) : null;

    // Mỗi kỳ vẽ 5 cột = top 5 sản phẩm của kỳ đó (giống "Theo quý" ở mọi chế độ lọc)
    if (!selectedRow) {
      const groups = buckets.map((_, i) =>
        rows
          .map((r) => ({ name: r.name, val: rowVals(r)[i] }))
          .sort((a, b) => b.val - a.val)
          .slice(0, 5),
      );
      const maxVal = Math.max(0, ...groups.flat().map((g) => g.val));
      const scaleMax = renderChartYAxis("prodChartYAxis", maxVal);
      const barPct = (v) =>
        v > 0 ? Math.max(4, Math.round((v / scaleMax) * 100)) : 0;

      barsBox.innerHTML = groups
        .map(
          (group, i) => `
        <div class="bar-col ${group.some((g) => g.val > 0) ? "has-revenue" : "is-zero"}">
          <div class="grp-bars">
            ${group.map((g, rank) => `<div class="grp-bar" style="height:${barPct(g.val)}%;background:${PROD_TOP_COLORS[rank]}"></div>`).join("")}
          </div>
        </div>
      `,
        )
        .join("");

      const xAxisEl = document.getElementById("prodChartXAxis");
      if (xAxisEl) {
        xAxisEl.innerHTML = buckets
          .map(
            (ql, i) =>
              `<div class="x-axis-item ${groups[i].some((g) => g.val > 0) ? "has-revenue" : ""}">${axisBucketLabel(ql)}</div>`,
          )
          .join("");
      }

      const prodLegendEl = document.getElementById("prodChartLegend");
      if (prodLegendEl) {
        prodLegendEl.classList.remove("is-single", "is-many");
        if (buckets.length > 4) prodLegendEl.classList.add("is-many");
        else if (buckets.length === 1) prodLegendEl.classList.add("is-single");
        prodLegendEl.style.gridTemplateColumns =
          buckets.length > 1 && buckets.length <= 4
            ? `repeat(${buckets.length}, minmax(0, 1fr))`
            : "";
        prodLegendEl.innerHTML = buckets
          .map((ql, i) => {
            const activeItems = groups[i].filter((g) => Number(g.val) > 0);
            return `
            <div class="report-q-leg-col">
              <div class="report-q-leg-title">${esc(ql)}</div>
              ${
                activeItems.length > 0
                  ? activeItems
                      .map(
                        (g, rank) => `
                    <div class="report-q-leg-row" title="${esc(g.name)}: ${formatMoney(g.val)}">
                      <span class="report-q-leg-swatch" style="background:${PROD_TOP_COLORS[rank]}"></span>
                      <span class="report-q-leg-name">${esc(g.name)}</span>
                    </div>
                  `,
                      )
                      .join("")
                  : `<span class="report-q-leg-empty">Chưa có dữ liệu</span>`
              }
            </div>
          `;
          })
          .join("");
      }
      return;
    }

    const bucketValues = buckets.map((_, i) =>
      selectedRow
        ? rowVals(selectedRow)[i] || 0
        : rows.reduce((a, r) => a + (rowVals(r)[i] || 0), 0),
    );
    const maxVal = Math.max(...bucketValues, 0);
    const scaleMax = renderChartYAxis("prodChartYAxis", maxVal);
    const tooltipRows = selectedRow ? [selectedRow] : rows.slice(0, 3);

    barsBox.innerHTML = bucketValues
      .map((num, i) => {
        const hasRevenue = num > 0;
        const pct = hasRevenue
          ? Math.max(10, Math.round((num / scaleMax) * 100))
          : 0;
        const delayMs = Math.min(i * 30, 380);
        return `
        <div class="bar-col ${hasRevenue ? "has-revenue" : "is-zero"}">
          <div class="bar-fill" style="height:${pct}%; --bar-h:${pct}%; --bar-delay:${delayMs}ms;"></div>
        </div>
      `;
      })
      .join("");

    const xAxisEl = document.getElementById("prodChartXAxis");
    if (xAxisEl) {
      xAxisEl.innerHTML = buckets
        .map(
          (ql, i) =>
            `<div class="x-axis-item ${bucketValues[i] > 0 ? "has-revenue" : ""}">${axisBucketLabel(ql)}</div>`,
        )
        .join("");
    }

    const prodLegendEl = document.getElementById("prodChartLegend");
    if (prodLegendEl) {
      const totalSelected = bucketValues.reduce(
        (a, b) => a + (Number(b) || 0),
        0,
      );
      prodLegendEl.classList.remove("is-many");
      prodLegendEl.classList.add("is-single");
      prodLegendEl.style.gridTemplateColumns = "";
      prodLegendEl.innerHTML = `
        <span class="report-legend-item">
          <span class="report-legend-swatch g-rev"></span>
          <span>${esc(selectedRow ? selectedRow.name : "Tổng doanh thu sản phẩm")}:</span>
          <strong class="report-legend-val">${formatMoney(totalSelected)}</strong>
        </span>
      `;
    }
  }

  // Năm dùng chung hiện tại của bộ lọc chung (dùng cho các bảng còn lại)
  function sharedFilterYear() {
    const ySel = document.getElementById("analyticsYearSelect")?.value || "";
    if (currentAnalyticsPeriod === "quarter") {
      return (
        document.getElementById("analyticsQuarterYearSelect")?.value || ySel
      );
    }
    if (currentAnalyticsPeriod === "month") {
      return document.getElementById("analyticsMonthYearSelect")?.value || ySel;
    }
    return ySel;
  }

  // Tham số bộ lọc pill cho 1 trong 2 bảng chính (key: "sum" | "prod")
  function buildReportQParams(key) {
    const st = reportFilterState[key];
    const p = [];
    const add = (k, v) => {
      if (v) p.push(`${k}=${encodeURIComponent(v)}`);
    };
    add(`${key}Mode`, st.mode);
    if (st.mode === "month") {
      add(
        `${key}Month`,
        document.getElementById(`${key}MonthSelect`)?.value || "all",
      );
      add(
        `${key}Year`,
        document.getElementById(`${key}MonthYearSelect`)?.value,
      );
    } else if (st.mode === "quarter") {
      // Quý = "all" -> 4 cột quý của năm; quý cụ thể -> 3 tháng của quý (hoặc 1 tháng nếu chọn)
      const qVal =
        document.getElementById(`${key}QuarterSelect`)?.value || "all";
      add(
        `${key}Year`,
        document.getElementById(`${key}QuarterYearSelect`)?.value,
      );
      add(`${key}Quarter`, qVal);
      if (qVal !== "all") {
        add(
          `${key}Month`,
          document.getElementById(`${key}QuarterMonthSelect`)?.value || "all",
        );
      }
    } else {
      add(`${key}Year`, document.getElementById(`${key}YearSelect`)?.value);
    }
    return p.join("&");
  }

  // Tham số bộ lọc chung cho 2 bảng còn lại (nhân viên, khách hàng)
  function buildSharedQParams() {
    const p = [];
    const add = (k, v) => {
      if (v) p.push(`${k}=${encodeURIComponent(v)}`);
    };
    add("sharedMode", currentAnalyticsPeriod);
    if (currentAnalyticsPeriod === "quarter") {
      const qVal =
        document.getElementById("analyticsQuarterSelect")?.value || "all";
      add(
        "sharedYear",
        document.getElementById("analyticsQuarterYearSelect")?.value,
      );
      add("sharedQuarter", qVal);
      if (qVal !== "all") {
        add(
          "sharedMonth",
          document.getElementById("analyticsQuarterMonthSelect")?.value ||
            "all",
        );
      }
    } else if (currentAnalyticsPeriod === "month") {
      add(
        "sharedYear",
        document.getElementById("analyticsMonthYearSelect")?.value,
      );
      add(
        "sharedMonth",
        document.getElementById("analyticsMonthSelect")?.value || "all",
      );
    } else {
      add("sharedYear", document.getElementById("analyticsYearSelect")?.value);
    }
    return p.join("&");
  }

  let reportsReqSeq = 0;

  async function loadReports(forceRefresh = false) {
    if (!permissions.includes("analytics")) return;
    const reqSeq = ++reportsReqSeq;
    try {
      initAnalyticsInputs();
      const params = [
        buildReportQParams("sum"),
        buildReportQParams("prod"),
        buildSharedQParams(),
      ];
      const year = sharedFilterYear();
      if (year) params.push(`year=${encodeURIComponent(year)}`);
      if (forceRefresh === true) params.push("refresh=1");
      const data = await api(`/reports?${params.filter(Boolean).join("&")}`);
      if (reqSeq !== reportsReqSeq) return;
      state.reports = data;

      renderReports();
    } catch (err) {
      if (reqSeq !== reportsReqSeq) return;
      console.error("Lỗi tải báo cáo tổng hợp:", err);
      toast("Lỗi tải báo cáo tổng hợp: " + err.message, "error");
    }
  }

  window.loadReports = loadReports;

  // Trạng thái bộ lọc pill của 2 bảng chính (mặc định: theo tháng - tất cả 12 tháng của năm hiện tại)
  const reportFilterState = {
    sum: { mode: "quarter" },
    prod: { mode: "quarter" },
  };

  // Đổi chế độ bộ lọc pill cho 1 bảng chính
  function setReportFilterMode(key, mode) {
    reportFilterState[key].mode = mode;
    const box = document.getElementById(`${key}PillFilter`);
    box
      ?.querySelectorAll(".pill-seg-btn")
      .forEach((b) =>
        b.classList.toggle("active", b.getAttribute("data-qmode") === mode),
      );
    syncSegmentedPillSlider(box, false);
    ["Month", "Quarter", "Year"].forEach((suf) => {
      const g = document.getElementById(`${key}Group${suf}`);
      if (g) {
        const show = mode === suf.toLowerCase();
        g.style.display = show ? "flex" : "none";
        if (show) triggerFilterGroupAnim(g);
      }
    });
    loadReports();
  }

  [
    ["sumPillFilter", "sum"],
    ["prodPillFilter", "prod"],
  ].forEach(([id, key]) => {
    document.getElementById(id)?.addEventListener("click", (e) => {
      const btn = e.target.closest(".pill-seg-btn");
      if (!btn) return;
      setReportFilterMode(key, btn.getAttribute("data-qmode"));
    });
  });

  // Bấm dòng dữ liệu -> lọc biểu đồ theo dòng đó; bấm lại (hoặc Enter/Space) để bỏ lọc
  [
    ["reportQuarterlySummary", "sum"],
    ["reportProductQuarters", "prod"],
  ].forEach(([id, key]) => {
    const box = document.getElementById(id);
    if (!box) return;
    const toggle = (row) => {
      if (!state.reports) return;
      const value = row.getAttribute("data-report-key");
      reportSelection[key] = reportSelection[key] === value ? null : value;
      // Chỉ đổi trạng thái chọn trên các dòng đã có + vẽ lại riêng biểu đồ (không dựng lại bảng)
      box.querySelectorAll(".clickable-row").forEach((r) => {
        const on = r.getAttribute("data-report-key") === reportSelection[key];
        r.classList.toggle("selected-row", on);
        r.setAttribute("aria-pressed", String(on));
      });
      updateReportChartTitles();
      if (key === "sum")
        renderQuarterSummaryChart(reportSummaryData(), reportSelection.sum);
      else
        renderQuarterProductsChart(reportProductData(), reportSelection.prod);
    };
    box.addEventListener("click", (e) => {
      const row = e.target.closest(".clickable-row");
      if (row) toggle(row);
    });
    box.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      const row = e.target.closest(".clickable-row");
      if (!row) return;
      e.preventDefault();
      toggle(row);
    });
  });

  // Đổi quý -> cập nhật ngay tức thì (0ms) danh sách "Tất cả" + 3 tháng của quý + ẩn/hiện dropdown tháng và tải ngay dữ liệu
  ["sum", "prod"].forEach((key) => {
    const qSel = document.getElementById(`${key}QuarterSelect`);
    const mSel = document.getElementById(`${key}QuarterMonthSelect`);
    const syncMonths = () => {
      if (!qSel || !mSel) return;
      if (qSel.value !== "all" && mSel.dataset.quarter !== String(qSel.value)) {
        buildQuarterMonthOptions(mSel, qSel.value, true, false);
      }
      syncQuarterMonthControl(qSel, mSel);
    };
    qSel?.addEventListener("input", syncMonths);
    qSel?.addEventListener("change", () => {
      if (qSel.value !== "all") {
        buildQuarterMonthOptions(mSel, qSel.value, true, false);
      }
      syncQuarterMonthControl(qSel, mSel);
      loadReports();
    });
    mSel?.addEventListener("change", () => loadReports());
    document
      .getElementById(`${key}QuarterYearSelect`)
      ?.addEventListener("change", () => loadReports());
    document
      .getElementById(`${key}MonthSelect`)
      ?.addEventListener("change", () => loadReports());
    document
      .getElementById(`${key}MonthYearSelect`)
      ?.addEventListener("change", () => loadReports());
    document
      .getElementById(`${key}YearSelect`)
      ?.addEventListener("change", () => loadReports());
  });

  // Bộ lọc chung (analytics): đổi Quý cập nhật ngay 3 tháng của quý đó + tự động lọc dữ liệu ngay lập tức
  const sharedQuarterSel = document.getElementById("analyticsQuarterSelect");
  const sharedQuarterMonthSel = document.getElementById(
    "analyticsQuarterMonthSelect",
  );
  if (sharedQuarterSel && sharedQuarterMonthSel) {
    const sharedLabelEl = document.getElementById("analyticsQuarterMonthLabel");
    sharedQuarterSel.addEventListener("input", () => {
      if (
        sharedQuarterSel.value !== "all" &&
        sharedQuarterMonthSel.dataset.quarter !== String(sharedQuarterSel.value)
      ) {
        buildQuarterMonthOptions(
          sharedQuarterMonthSel,
          sharedQuarterSel.value,
          true,
          false,
        );
      }
      syncQuarterMonthControl(
        sharedQuarterSel,
        sharedQuarterMonthSel,
        sharedLabelEl,
      );
    });
    sharedQuarterSel.addEventListener("change", () => {
      if (sharedQuarterSel.value !== "all") {
        buildQuarterMonthOptions(
          sharedQuarterMonthSel,
          sharedQuarterSel.value,
          true,
          false,
        );
      }
      syncQuarterMonthControl(
        sharedQuarterSel,
        sharedQuarterMonthSel,
        sharedLabelEl,
      );
      loadAnalytics({ period: currentAnalyticsPeriod });
      loadReports();
    });
  }

  [
    "analyticsQuarterMonthSelect",
    "analyticsQuarterYearSelect",
    "analyticsMonthSelect",
    "analyticsMonthYearSelect",
    "analyticsYearSelect",
  ].forEach((id) => {
    document.getElementById(id)?.addEventListener("change", () => {
      loadAnalytics({ period: currentAnalyticsPeriod });
      loadReports();
    });
  });

  // Nút "Lọc dữ liệu" riêng của 2 bảng chính -> tải lại báo cáo
  ["sumApplyBtn", "prodApplyBtn"].forEach((id) => {
    document.getElementById(id)?.addEventListener("click", loadReports);
  });

  // In báo cáo tổng hợp ra cửa sổ riêng -> người dùng chọn "Save as PDF"
  window.printReportsWindow = () => {
    const r = state.reports;
    if (!r) {
      toast("Chưa có dữ liệu báo cáo để in. Vui lòng thử lại!", "error");
      return;
    }
    const printWindow = window.open("", "_blank", "width=900,height=700");
    if (!printWindow) {
      alert("Trình duyệt đã chặn cửa sổ in. Vui lòng cho phép popup.");
      return;
    }

    const tables = reportTableData();
    const money = (n) => formatMoney(n || 0);
    const fmtCells = (cells) => cells.map((c, i) => (i === 0 ? c : money(c)));

    const table = (spec) => {
      if (!spec.rows.length) return "";
      return `
        <h3>${esc(spec.title)}${spec.label ? ` <span class="rep-period">(${esc(spec.label)})</span>` : ""}</h3>
        <table>
          <thead><tr>${spec.headers.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead>
          <tbody>
            ${spec.rows
              .map(
                (cells) =>
                  `<tr>${fmtCells(cells)
                    .map(
                      (c, i) =>
                        `<td class="${i === 0 ? "name" : "text-right"}">${esc(c)}</td>`,
                    )
                    .join("")}</tr>`,
              )
              .join("")}
            ${
              spec.foot
                ? `<tr class="total-row">${fmtCells(spec.foot)
                    .map(
                      (c, i) =>
                        `<td class="${i === 0 ? "name" : "text-right"}">${esc(c)}</td>`,
                    )
                    .join("")}</tr>`
                : ""
            }
          </tbody>
        </table>`;
    };

    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>Báo cáo tổng hợp - Năm ${r.quarterlySummary?.year || r.currentYear}</title>
        <style>
          body { font-family: 'Segoe UI', Arial, sans-serif; padding: 30px; color: #222; }
          .rep-header { display: flex; justify-content: space-between; border-bottom: 2px solid #b98a3e; padding-bottom: 15px; margin-bottom: 20px; }
          .logo { font-size: 22px; font-weight: 700; color: #1b382b; }
          h3 { margin: 22px 0 8px; font-size: 15px; color: #1b382b; }
          table { width: 100%; border-collapse: collapse; margin: 8px 0 4px; }
          th, td { border: 1px solid #ddd; padding: 7px 9px; font-size: 12px; }
          th { background: #f8f6f0; text-align: right; }
          th:first-child, td.name { text-align: left; }
          td.text-right { text-align: right; }
          .total-row td { font-weight: 700; background: #f0f7f1; }
          .rep-period { font-weight: 400; color: #666; font-size: 12px; }
          @media print {
            button { display: none; }
          }
        </style>
      </head>
      <body>
        <div class="rep-header">
          <div>
            <div class="logo">SAIGON JEWELRY</div>
            <p style="margin: 4px 0; font-size: 12px; color: #666;">Trụ sở chính: TP. Hồ Chí Minh | MST: 0312345678</p>
          </div>
          <div style="text-align: right;">
            <h2 style="margin: 0; font-size: 18px; color: #b98a3e;">BÁO CÁO TỔNG HỢP</h2>
            <p style="margin: 4px 0; font-weight: 600;">Năm ${r.productQuarters?.year || r.currentYear}</p>
            <p style="margin: 0; font-size: 12px; color: #666;">Xuất lúc: ${new Date().toLocaleString("vi-VN")}</p>
          </div>
        </div>
        ${table(tables.sum)}
        ${table(tables.prod)}
        ${table(tables.emp)}
        ${table(tables.cust)}
        <div style="padding-top: 30px; text-align: center; color: #777; font-size: 12px;">
          <button onclick="window.print()" style="margin-top: 10px; padding: 8px 18px; cursor: pointer; background: #1b382b; color: #fff; border: none; border-radius: 4px;">In ngay / Lưu PDF</button>
        </div>
      </body>
      </html>
    `);
    printWindow.document.close();
  };

  // ---------- MODAL POPUP TIỆN ÍCH ----------
  // Đưa toàn bộ modal backdrop ra trực tiếp thẻ body để tránh bị giới hạn khung bởi transform của panel/module
  document.querySelectorAll(".admin-modal-backdrop").forEach((modalEl) => {
    if (modalEl.parentElement !== document.body) {
      document.body.appendChild(modalEl);
    }
  });

  window.openFormModal = (modalId) => {
    const modal = document.getElementById(modalId);
    if (modal) {
      if (modal.parentElement !== document.body) {
        document.body.appendChild(modal);
      }
      modal.hidden = false;
      modal.removeAttribute("hidden");
    }
  };

  window.closeFormModal = (modalId) => {
    const modal = document.getElementById(modalId);
    if (modal) {
      modal.hidden = true;
      modal.setAttribute("hidden", "");
    }
  };

  function showModal(title, html) {
    const backdrop = document.getElementById("detailModal");
    const titleEl = document.getElementById("modalTitle");
    const bodyEl = document.getElementById("modalBody");
    if (!backdrop || !titleEl || !bodyEl) return;
    titleEl.textContent = title;
    bodyEl.innerHTML = html;
    backdrop.hidden = false;
  }

  const modalClose = document.getElementById("modalCloseBtn");
  if (modalClose) {
    modalClose.addEventListener("click", () => {
      const backdrop = document.getElementById("detailModal");
      if (backdrop) backdrop.hidden = true;
    });
  }

  // ---------- CHUYỂN TAB & ROUTING ----------
  window.switchTab = (rawName) => {
    let moduleName = String(rawName || "overview");
    let promoSub = null;
    if (moduleName === "promotions" || moduleName.startsWith("promotions-")) {
      const subPart = moduleName.startsWith("promotions-")
        ? moduleName.slice("promotions-".length)
        : "all";
      promoSub = PROMO_SUB_META[subPart] ? subPart : "all";
      moduleName = "promotions";
    }

    if (!permissions.includes(moduleName)) {
      const fallback = permissions[0];
      if (!fallback) return;
      toast("Bạn không có quyền truy cập chức năng này.", "error");
      history.replaceState(null, "", "#" + fallback);
      moduleName = fallback;
      promoSub = null;
    }

    const navItems = document.querySelectorAll(".admin-nav-item");
    navItems.forEach((item) => {
      const href = item.getAttribute("href") || "";
      if (href.replace("#", "") === moduleName) {
        item.classList.add("is-active");
      } else {
        item.classList.remove("is-active");
      }
    });

    const promoNavGroup = document.querySelector(
      '.admin-nav-group[data-nav-group="promotions"]',
    );
    if (moduleName === "promotions") {
      if (promoNavGroup) promoNavGroup.classList.add("is-open");
      const nextSub = promoSub || "all";
      if (state.currentPromoType !== nextSub) {
        state.promoPinnedId = null;
        state.promoPreviewId = null;
      }
      syncPromoSubSectionUI(nextSub);
    } else {
      document
        .querySelectorAll(".admin-nav-subitem[data-promo-sub]")
        .forEach((el) => el.classList.remove("is-sub-active"));
    }

    const modules = document.querySelectorAll(".admin-module");
    modules.forEach((m) => {
      if (m.getAttribute("data-module") === moduleName) {
        m.removeAttribute("hidden");
        m.classList.add("active");
      } else {
        m.setAttribute("hidden", "hidden");
        m.classList.remove("active");
      }
    });

    // Cập nhật tiêu đề Topbar
    const titles = {
      overview: { eyebrow: "BẢNG ĐIỀU KHIỂN", title: "Tổng quan cửa hàng" },
      accounts: { eyebrow: "HỆ THỐNG", title: "Quản lý tài khoản & vai trò" },
      staff: { eyebrow: "NHÂN SỰ", title: "Quản lý nhân viên" },
      customers: { eyebrow: "KHÁCH HÀNG", title: "Quản lý khách hàng" },
      products: { eyebrow: "SẢN PHẨM", title: "Quản lý sản phẩm" },
      invoices: { eyebrow: "HÓA ĐƠN", title: "Quản lý hóa đơn" },
      promotions: PROMO_SUB_META[promoSub || "all"]
        ? {
            eyebrow: PROMO_SUB_META[promoSub || "all"].eyebrow,
            title: PROMO_SUB_META[promoSub || "all"].topbarTitle,
          }
        : { eyebrow: "KHUYẾN MÃI", title: "Chương trình khuyến mãi" },
      orders: { eyebrow: "ĐƠN HÀNG", title: "Quản lý đơn đặt hàng" },
      stock: { eyebrow: "KHO HÀNG", title: "Quản lý nhập hàng" },
      suppliers: { eyebrow: "ĐỐI TÁC", title: "Quản lý nhà cung cấp" },
      analytics: { eyebrow: "BÁO CÁO", title: "Thống kê & Phân tích" },
    };
    const t = titles[moduleName] || titles.overview;
    const eb = document.getElementById("topbarEyebrow");
    const tt = document.getElementById("topbarTitle");
    if (eb) eb.textContent = t.eyebrow;
    if (tt) animateTopbarTitle(t.title);
    requestAnimationFrame(() => {
      updateSidebarPill();
      if (moduleName === "analytics") syncAllSegmentedPillSliders(true);
    });

    // Kích hoạt load dữ liệu
    switch (moduleName) {
      case "overview":
        loadOverview();
        break;
      case "accounts":
        loadAccounts();
        break;
      case "staff":
        loadStaff();
        break;
      case "customers":
        loadCustomers();
        break;
      case "products":
        loadProducts();
        break;
      case "invoices":
        loadInvoices();
        break;
      case "promotions":
        loadPromotions();
        break;
      case "orders":
        loadOrders();
        break;
      case "stock":
        loadStock();
        break;
      case "suppliers":
        loadSuppliers();
        break;
      case "analytics":
        loadAnalytics();
        loadReports();
        break;
    }
  };

  // Lắng nghe click sidebar (mục chính + mục con Khuyến mãi + nút thu gọn/mở rộng)
  const promoNavToggle = document.getElementById("promoNavToggle");
  if (promoNavToggle) {
    promoNavToggle.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const grp = promoNavToggle.closest(".admin-nav-group");
      if (grp) {
        grp.classList.toggle("is-open");
        requestAnimationFrame(updateSidebarPill);
      }
    });
  }

  document.querySelectorAll(".admin-nav-item").forEach((item) => {
    item.addEventListener("click", (e) => {
      e.preventDefault();
      const target = item.getAttribute("href")?.replace("#", "") || "overview";
      history.pushState(null, "", "#" + target);
      switchTab(target);
    });
  });

  document.querySelectorAll(".admin-nav-subitem").forEach((item) => {
    item.addEventListener("click", (e) => {
      e.preventDefault();
      const target =
        item.getAttribute("href")?.replace("#", "") || "promotions";
      history.pushState(null, "", "#" + target);
      switchTab(target);
    });
  });

  // Nút làm mới dữ liệu (hoạt động đồng bộ cho mọi vai trò: Admin, Nhân viên bán hàng, Thủ kho)
  const refreshBtn = document.getElementById("refreshDataBtn");
  if (refreshBtn) {
    refreshBtn.addEventListener("click", async () => {
      if (refreshBtn.disabled) return;
      const origText = refreshBtn.textContent;
      refreshBtn.disabled = true;
      refreshBtn.textContent = "Đang làm mới...";
      try {
        const activeModEl = document.querySelector(
          ".admin-module.active[data-module]",
        );
        const rawHash = window.location.hash.replace("#", "");
        const activeMod =
          activeModEl?.getAttribute("data-module") ||
          (rawHash.startsWith("promotions-") ? "promotions" : rawHash) ||
          permissions[0] ||
          "overview";

        const tasks = [refreshSession()];
        const getVal = (id) => document.getElementById(id)?.value || "";

        switch (activeMod) {
          case "overview":
            tasks.push(loadOverview());
            break;
          case "accounts":
            tasks.push(
              Promise.resolve(loadAccounts(getVal("accountSearch"))).then(
                () => {
                  if (selectedAccountId) window.editAccount(selectedAccountId);
                },
              ),
            );
            if (typeof loadUnlockRequests === "function")
              tasks.push(loadUnlockRequests());
            break;
          case "staff":
            tasks.push(
              Promise.resolve(loadStaff(getVal("staffSearch"))).then(() => {
                if (selectedStaffId) window.editStaff(selectedStaffId);
              }),
            );
            break;
          case "customers":
            tasks.push(
              Promise.resolve(loadCustomers(getVal("customerSearch"))).then(
                () => {
                  if (selectedCustomerId)
                    window.editCustomer(selectedCustomerId);
                },
              ),
            );
            break;
          case "products":
            tasks.push(
              Promise.resolve(loadProducts()).then(() => {
                if (selectedProductId) window.editProduct(selectedProductId);
              }),
            );
            break;
          case "invoices":
            tasks.push(loadInvoices(getVal("invoiceSearch")));
            break;
          case "promotions":
            tasks.push(loadPromotions());
            break;
          case "orders":
            tasks.push(loadOrders(getVal("orderSearch")));
            break;
          case "stock":
            tasks.push(loadStock(getVal("stockSearch")));
            break;
          case "suppliers":
            tasks.push(loadSuppliers(getVal("supplierSearch")));
            break;
          case "analytics":
            tasks.push(loadAnalytics(true), loadReports(true));
            break;
          default:
            switchTab(activeMod);
            break;
        }

        await Promise.all(tasks);
        toast("Đã đồng bộ dữ liệu mới nhất từ Supabase!");
      } catch (err) {
        toast(
          "Lỗi làm mới dữ liệu: " +
            (err?.message || "Không thể kết nối máy chủ"),
          "error",
        );
      } finally {
        refreshBtn.disabled = false;
        refreshBtn.textContent = origText;
      }
    });
  }

  // ---------- KIỂM TRA email ĐÃ TỒN TẠI (trước khi submit) ----------
  // Helper: hiển thị/ẩn lỗi email trùng
  function updateEmailError(input, exists) {
    const span = input.nextElementSibling;
    if (!span || !span.classList.contains("email-exists-error")) return;
    if (exists) {
      span.style.display = "inline";
    } else {
      span.style.display = "none";
    }
  }

  // 1. Account Form
  const accountForm = document.getElementById("accountForm");
  if (accountForm) {
    const accountEmail = accountForm.querySelector('[name="email"]');
    if (accountEmail) {
      accountEmail.addEventListener("blur", async (e) => {
        const email = e.target.value.trim();
        if (!email) {
          updateEmailError(accountEmail, false);
          return;
        }
        // Kiểm tra xem email đã tồn tại trong state.accounts không
        const exists =
          state.accounts &&
          state.accounts.some(
            (a) =>
              a && a.email && a.email.toLowerCase() === email.toLowerCase(),
          );
        updateEmailError(accountEmail, exists);
      });
    }
    accountForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(accountForm);
      const id = fd.get("id");
      const role = fd.get("role");
      const status = fd.get("status") || (id ? null : "Hoạt động");
      const body = {
        name: fd.get("name"),
        email: fd.get("email"),
        phone: fd.get("phone"),
        password: fd.get("password") || undefined,
        ...(role ? { role } : {}),
        ...(status ? { status } : {}),
      };
      try {
        if (id) {
          await api(`/accounts/${id}`, { method: "PUT", body });
          if (body.status !== undefined) {
            broadcast("ACCOUNT_CHANGED", {
              userId: id,
              email: body.email,
              isActive: body.status === "Hoạt động",
            });
          }
          toast("Đã cập nhật tài khoản trên Supabase!");
        } else {
          await api("/accounts", { method: "POST", body });
          toast("Đã thêm tài khoản mới vào Supabase!");
        }
        accountForm.reset();
        accountForm.querySelector('[name="id"]').value = "";
        document.getElementById("accountFormTitle").textContent =
          "Thêm tài khoản mới";
        closeFormModal("accountsModal");
        loadAccounts();
      } catch (err) {
        toast("Lỗi: " + err.message, "error");
      }
    });
  }

  // 2. Staff Form
  const staffForm = document.getElementById("staffForm");
  if (staffForm) {
    const staffEmail = staffForm.querySelector('[name="email"]');
    if (staffEmail) {
      staffEmail.addEventListener("blur", (e) => {
        const email = e.target.value.trim();
        if (!email) {
          updateEmailError(staffEmail, false);
          return;
        }
        // Kiểm tra xem email đã tồn tại trong state.staff không
        const exists =
          state.staff &&
          state.staff.some(
            (s) =>
              s && s.email && s.email.toLowerCase() === email.toLowerCase(),
          );
        updateEmailError(staffEmail, exists);
      });
    }
    staffForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(staffForm);
      const id = fd.get("id");
      const position = fd.get("position");
      const status = fd.get("status");
      const body = {
        name: fd.get("name"),
        phone: fd.get("phone"),
        address: fd.get("address"),
      };
      // SALES_STAFF self-edit: only name/phone/address are accepted by the backend.
      if (!scopes.staffSelfOnly) {
        body.email = fd.get("email");
        if (position) body.position = position;
        if (status) body.status = status;
        else if (!id) body.status = "Làm việc";
      }
      try {
        if (id) {
          await api(`/staff/${id}`, { method: "PUT", body });
          toast("Đã cập nhật nhân viên!");
        } else {
          await api("/staff", { method: "POST", body });
          toast("Đã thêm nhân viên mới!");
        }
        staffForm.reset();
        staffForm.querySelector('[name="id"]').value = "";
        document.getElementById("staffFormTitle").textContent =
          "Thêm nhân viên";
        closeFormModal("staffModal");
        loadStaff();
      } catch (err) {
        toast("Lỗi: " + err.message, "error");
      }
    });
  }

  // 3. Customer Form
  const customerForm = document.getElementById("customerForm");
  if (customerForm) {
    const customerEmail = customerForm.querySelector('[name="email"]');
    if (customerEmail) {
      customerEmail.addEventListener("blur", (e) => {
        const email = e.target.value.trim();
        if (!email) {
          updateEmailError(customerEmail, false);
          return;
        }
        // Kiểm tra xem email đã tồn tại trong state.customers không
        const exists =
          state.customers &&
          state.customers.some(
            (c) =>
              c && c.email && c.email.toLowerCase() === email.toLowerCase(),
          );
        updateEmailError(customerEmail, exists);
      });
    }
    const custDobInput = customerForm.querySelector('[name="dob"]');
    if (custDobInput) {
      const maxYear = new Date().getFullYear() - 18;
      custDobInput.min = "1900-01-01";
      custDobInput.max = `${maxYear}-12-31`;
    }
    customerForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(customerForm);
      const id = fd.get("id");
      const rawDob = (fd.get("dob") || "").trim();
      if (rawDob) {
        const maxYear = new Date().getFullYear() - 18;
        const m = rawDob.match(/^(\d{4})-(\d{2})-(\d{2})/);
        if (!m || parseInt(m[1], 10) > maxYear || parseInt(m[1], 10) < 1900) {
          toast(
            `Ngày sinh không hợp lệ: Năm sinh phải từ năm ${maxYear} trở về trước (trên 18 tuổi).`,
            "error",
          );
          return;
        }
      }
      const body = {
        name: fd.get("name"),
        email: fd.get("email"),
        phone: fd.get("phone"),
        dob: rawDob || null,
        address: fd.get("address"),
        status: id ? fd.get("status") : "Hoạt động",
      };
      try {
        if (id) {
          await api(`/customers/${id}`, { method: "PUT", body });
          if (body.status !== undefined) {
            broadcast("ACCOUNT_CHANGED", {
              userId: id,
              email: body.email,
              isActive: body.status === "Hoạt động",
            });
          }
          toast("Đã cập nhật khách hàng!");
        } else {
          await api("/customers", { method: "POST", body });
          toast("Đã tạo khách hàng mới!");
        }
        customerForm.reset();
        customerForm.querySelector('[name="id"]').value = "";
        closeFormModal("customersModal");
        loadCustomers();
      } catch (err) {
        toast("Lỗi: " + err.message, "error");
      }
    });
  }

  // 3b. Import Excel (.xlsx) cho nhân viên và khách hàng
  async function readImportRows(file) {
    if (typeof XLSX === "undefined") {
      throw new Error("Thư viện đọc Excel chưa tải xong, vui lòng thử lại.");
    }
    if (!/\.xlsx$/i.test(file.name)) {
      throw new Error("Chỉ hỗ trợ file .xlsx.");
    }
    const wb = XLSX.read(await file.arrayBuffer(), {
      type: "array",
      cellDates: true,
    });
    const ws = wb.Sheets[wb.SheetNames[0]];
    return XLSX.utils.sheet_to_json(ws, {
      header: 1,
      defval: "",
      blankrows: false,
      raw: true,
    });
  }

  function bindImport(kind) {
    const button = document.querySelector(`[data-import="${kind}"]`);
    const input = document.getElementById(`${kind}ImportInput`);
    if (!button || !input) return;

    button.addEventListener("click", () => {
      input.value = "";
      input.click();
    });

    input.addEventListener("change", async () => {
      const file = input.files && input.files[0];
      if (!file) return;

      const label = kind === "staff" ? "nhân viên" : "khách hàng";
      const originalText = button.textContent;
      button.disabled = true;
      button.textContent = "Đang nhập...";
      try {
        const rows = await readImportRows(file);
        const result = JewelsImport.mapRows(rows, kind);
        if (result.missingHeaders.length) {
          const names = result.missingHeaders
            .map((f) => JewelsImport.FIELD_LABELS[f])
            .join(", ");
          alert(`File thiếu cột bắt buộc: ${names}.`);
          return;
        }

        const problems = result.errors.slice();
        const current = kind === "staff" ? state.staff : state.customers;
        const existing = new Set(
          (current || []).map((item) => String(item.email || "").toLowerCase()),
        );
        const fresh = [];
        result.items.forEach((item) => {
          const email = item.data.email.toLowerCase();
          if (existing.has(email)) {
            problems.push({
              row: item.row,
              reason: "Email đã tồn tại trong hệ thống.",
            });
            return;
          }
          existing.add(email);
          fresh.push(item);
        });

        if (fresh.length === 0) {
          alert(importSummary(0, 0, problems, label));
          return;
        }
        if (
          !confirm(`Tìm thấy ${fresh.length} ${label} hợp lệ. Tiếp tục nhập?`)
        )
          return;

        let ok = 0;
        for (const item of fresh) {
          try {
            await api(kind === "staff" ? "/staff" : "/customers", {
              method: "POST",
              body: item.data,
            });
            ok++;
          } catch (err) {
            problems.push({ row: item.row, reason: err.message });
          }
        }

        await (kind === "staff" ? loadStaff() : loadCustomers());
        if (permissions.includes("accounts")) loadAccounts();

        const message = importSummary(ok, fresh.length, problems, label);
        if (problems.length) {
          console.warn("[Import]", problems);
          alert(message);
        } else {
          toast(message);
        }
      } catch (err) {
        toast("Lỗi đọc file: " + err.message, "error");
      } finally {
        button.disabled = false;
        button.textContent = originalText;
        input.value = "";
      }
    });
  }

  function importSummary(ok, total, problems, label) {
    let message = `Đã nhập ${ok}/${total} ${label}.`;
    if (problems.length) {
      message += `\n${problems.length} dòng bị bỏ qua:`;
      problems.slice(0, 10).forEach((p) => {
        message += `\n- Dòng ${p.row}: ${p.reason}`;
      });
      if (problems.length > 10)
        message += `\n... và ${problems.length - 10} dòng khác (xem Console).`;
    }
    return message;
  }

  bindImport("staff");
  bindImport("customers");

  // 4. Product Form
  const productForm = document.getElementById("productForm");
  if (productForm) {
    productForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(productForm);
      const id = fd.get("id");
      const variantId = fd.get("variantId");
      const body = scopes.productStockOnly
        ? {
            stock: Number(fd.get("stock")),
            ...(variantId ? { variantId: Number(variantId) } : {}),
          }
        : {
            name: fd.get("name"),
            categoryId: fd.get("categoryId"),
            price: Number(fd.get("price")),
            stock: Number(fd.get("stock")),
            image: fd.get("image"),
            description: fd.get("description"),
            status: fd.get("status"),
            ...(variantId ? { variantId: Number(variantId) } : {}),
          };
      try {
        if (id) {
          await api(`/products/${id}`, { method: "PUT", body });
          toast("Đã cập nhật sản phẩm!");
        } else {
          await api("/products", { method: "POST", body });
          toast("Đã thêm sản phẩm mới vào kho!");
        }
        productForm.reset();
        productForm.querySelector('[name="id"]').value = "";
        document.getElementById("productFormTitle").textContent =
          "Thông tin sản phẩm";
        window.closeProductDetail();
        loadProducts();
      } catch (err) {
        toast("Lỗi: " + err.message, "error");
      }
    });
  }

  // 7. Order Form (Update Status)
  const orderForm = document.getElementById("orderForm");
  if (orderForm) {
    orderForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(orderForm);
      const id = fd.get("id");
      const targetStatus = fd.get("status");
      if (!id || !targetStatus) return;

      const submitBtn = document.getElementById("orderSubmitBtn");
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = "Đang xử lý...";
      }

      try {
        const res = await api(`/orders/${id}/status`, {
          method: "PUT",
          body: { status: targetStatus },
        });

        toast(
          res.message || `Đã cập nhật trạng thái đơn sang "${targetStatus}"!`,
          "success",
        );

        broadcast("ORDER_STATUS_CHANGED", {
          orderId: Number(id),
          status: res.status || targetStatus,
        });

        closeFormModal("ordersModal");
        await Promise.all([
          loadOrders(),
          permissions.includes("invoices") && typeof loadInvoices === "function"
            ? loadInvoices()
            : Promise.resolve(),
          permissions.includes("overview") && typeof loadOverview === "function"
            ? loadOverview()
            : Promise.resolve(),
          permissions.includes("analytics") &&
          typeof loadAnalytics === "function"
            ? loadAnalytics()
            : Promise.resolve(),
        ]);
      } catch (err) {
        toast("Lỗi cập nhật: " + err.message, "error");
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = "Xác nhận chuyển";
        }
      }
    });
  }

  // 8. Stock Form (Tạo phiếu nhập)
  const stockForm = document.getElementById("stockForm");
  const addReceiptItemBtn = document.getElementById("addReceiptItemBtn");
  const addNewReceiptItemBtn = document.getElementById("addNewReceiptItemBtn");
  const receiptItemsContainer = document.getElementById(
    "receiptItemsContainer",
  );

  function updateReceiptItemLabels() {
    if (!receiptItemsContainer) return;
    receiptItemsContainer
      .querySelectorAll(".receipt-item-row")
      .forEach((row, index) => {
        row.dataset.index = String(index);
        const heading = row.querySelector(".receipt-item-heading");
        if (heading) {
          const suffix =
            row.dataset.productMode === "new" ? " · Sản phẩm mới" : "";
          heading.textContent = `Mặt hàng ${index + 1}${suffix}`;
        }
        const variantRows = row.querySelectorAll(".receipt-new-variant-row");
        variantRows.forEach((variantRow, variantIndex) => {
          variantRow.dataset.variantIndex = String(variantIndex);
          const removeButton = variantRow.querySelector(
            ".receipt-remove-variant",
          );
          if (removeButton) removeButton.hidden = variantRows.length < 2;
        });
      });
  }

  function clearReceiptItemsForm() {
    if (!receiptItemsContainer) return;
    receiptItemsContainer.innerHTML = "";
  }

  function appendReceiptItemRow(mode) {
    if (!receiptItemsContainer) return;
    const rows = receiptItemsContainer.querySelectorAll(".receipt-item-row");
    receiptItemsContainer.insertAdjacentHTML(
      "beforeend",
      buildReceiptItemRow(rows.length, mode),
    );
    updateReceiptItemLabels();
    const newRow = receiptItemsContainer.lastElementChild;
    newRow?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    newRow
      ?.querySelector(
        mode === "new" ? '[name="itemProductName"]' : '[name="itemProductId"]',
      )
      ?.focus();
  }

  if (addReceiptItemBtn && receiptItemsContainer) {
    addReceiptItemBtn.addEventListener("click", () => {
      appendReceiptItemRow("existing");
    });
  }

  if (addNewReceiptItemBtn && receiptItemsContainer) {
    addNewReceiptItemBtn.addEventListener("click", () => {
      appendReceiptItemRow("new");
    });
  }

  if (receiptItemsContainer) {
    receiptItemsContainer.addEventListener("click", (event) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const addVariantButton = target.closest(".receipt-add-variant");
      if (addVariantButton) {
        const row = addVariantButton.closest(".receipt-item-row");
        const variantList = row?.querySelector(".receipt-new-variants");
        if (!variantList) return;
        variantList.insertAdjacentHTML(
          "beforeend",
          buildReceiptNewVariantRow(variantList.children.length),
        );
        updateReceiptItemLabels();
        variantList
          .lastElementChild?.querySelector('[name="itemProductType"]')
          ?.focus();
        return;
      }

      const removeVariantButton = target.closest(".receipt-remove-variant");
      if (removeVariantButton) {
        removeVariantButton.closest(".receipt-new-variant-row")?.remove();
        updateReceiptItemLabels();
        return;
      }

      const removeButton = target.closest(".receipt-remove-item");
      if (!removeButton) return;

      const row = removeButton.closest(".receipt-item-row");
      if (!row) return;
      row.remove();
      updateReceiptItemLabels();
    });

    receiptItemsContainer.addEventListener("change", (event) => {
      const target = event.target;
      if (!(target instanceof HTMLSelectElement)) return;
      const row = target.closest(".receipt-item-row");
      if (target.matches(".receipt-category-filter")) {
        const productSelect = row?.querySelector(".receipt-product-select");
        if (!productSelect) return;
        const categoryId = Number(target.value);
        const matchingProducts = (state.products || []).filter(
          (product) => Number(product.categoryId) === categoryId,
        );
        productSelect.innerHTML = categoryId
          ? `<option value="">-- Chọn sản phẩm --</option>${matchingProducts
              .map(
                (product) =>
                  `<option value="${Number(product.id)}">${escapeReceiptHtml(product.name)} (Tồn: ${product.stock})</option>`,
              )
              .join("")}`
          : '<option value="">-- Chọn danh mục trước --</option>';
        productSelect.disabled = !categoryId;
        renderReceiptVariantSlot(row, []);
        const costInput = row.querySelector('[name="itemUnitCost"]');
        if (costInput) {
          costInput.value = "";
          costInput.title = "";
        }
        return;
      }
      if (target.matches(".receipt-variant-select")) {
        const productId = Number(
          row?.querySelector(".receipt-product-select")?.value || 0,
        );
        const variantId = Number(target.value || 0);
        fillReceiptUnitCost(row, productId, variantId);
        return;
      }
      if (!target.matches(".receipt-product-select")) return;

      const productId = Number(target.value);
      if (!productId) {
        renderReceiptVariantSlot(row, []);
        fillReceiptUnitCost(row, 0, 0);
        return;
      }
      const product = (state.products || []).find(
        (item) => Number(item.id) === productId,
      );
      const variants = [...(product?.variants || [])].sort(
        (a, b) => Number(a.variant_id) - Number(b.variant_id),
      );
      const selectedVariantId = renderReceiptVariantSlot(row, variants);
      fillReceiptUnitCost(row, productId, selectedVariantId);
    });
  }

  if (stockForm) {
    stockForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(stockForm);
      const rows = [
        ...receiptItemsContainer.querySelectorAll(".receipt-item-row"),
      ];
      const items = rows.flatMap((row) => {
        if (row.dataset.productMode === "new") {
          const productName = row
            .querySelector('[name="itemProductName"]')
            ?.value.trim();
          const categoryId = row.querySelector('[name="itemCategoryId"]')?.value;
          return [
            ...row.querySelectorAll(".receipt-new-variant-row"),
          ].map((variantRow) => {
            const quantityInput = variantRow.querySelector(
              '[name="itemQuantity"]',
            );
            const costInput = variantRow.querySelector(
              '[name="itemUnitCost"]',
            );
            const quantity = Number(quantityInput?.value || 0);
            const unitCost = Number(costInput?.value || 0);
            return {
              isNew: true,
              productName,
              categoryId,
              productType: variantRow
                .querySelector('[name="itemProductType"]')
                ?.value.trim(),
              quantity,
              unitCost,
              unitCostEmpty: !costInput?.value.trim(),
            };
          });
        }

        const quantityInput = row.querySelector('[name="itemQuantity"]');
        const costInput = row.querySelector('[name="itemUnitCost"]');
        const quantity = Number(quantityInput?.value || 0);
        const unitCost = Number(costInput?.value || 0);
        const unitCostEmpty = !costInput?.value.trim();

        return [{
          productId: row.querySelector('[name="itemProductId"]')?.value,
          variantId: row.querySelector('[name="itemVariantId"]')?.value || null,
          quantity,
          unitCost,
          unitCostEmpty,
        }];
      });

      if (!items.length) {
        toast(
          "Vui lòng chọn một trong hai nút thêm sản phẩm để tạo dòng nhập hàng.",
          "error",
        );
        return;
      }

      const newProductGroups = new Map();
      items
        .filter((item) => item.isNew)
        .forEach((item) => {
          const key = String(item.productName || "").trim().toLowerCase();
          const group = newProductGroups.get(key) || {
            categoryId: String(item.categoryId || ""),
            items: [],
          };
          group.items.push(item);
          newProductGroups.set(key, group);
        });

      const invalidNewProductGroup = [...newProductGroups.values()].some(
        (group) => {
          const types = group.items.map((item) =>
            String(item.productType || "").trim().toLowerCase(),
          );
          return (
            group.items.some(
              (item) => String(item.categoryId || "") !== group.categoryId,
            ) ||
            (types.length > 1 && types.some((type) => !type)) ||
            new Set(types).size !== types.length
          );
        },
      );
      if (invalidNewProductGroup) {
        toast(
          "Các loại của cùng một sản phẩm phải khác nhau và có danh mục giống nhau. Nếu có nhiều loại, vui lòng nhập tên cho từng loại.",
          "error",
        );
        return;
      }

      if (
        items.some(
          (item) =>
            (!item.isNew && !item.productId) ||
            (item.isNew && (!item.productName || !item.categoryId)) ||
            item.quantity <= 0 ||
            !Number.isFinite(item.unitCost) ||
            item.unitCost < 0 ||
            item.unitCostEmpty,
        )
      ) {
        toast(
          "Vui lòng nhập đầy đủ sản phẩm, số lượng và đơn giá hợp lệ.",
          "error",
        );
        return;
      }

      const receiptItems = items.map(({ unitCostEmpty, ...item }) => item);
      const body = {
        supplierId: fd.get("supplierId"),
        date: fd.get("date") || null,
        note: fd.get("note"),
        items: receiptItems,
      };

      try {
        await api("/receipts", { method: "POST", body });
        toast(
          "Đã tạo phiếu nhập chờ nhập kho. Tồn kho sẽ được cộng sau khi xác nhận hàng đã nhập.",
          "success",
        );
        stockForm.reset();
        closeFormModal("stockModal");
        clearReceiptItemsForm();
        loadStock();
        loadProducts();
      } catch (err) {
        toast("Lỗi: " + err.message, "error");
      }
    });
  }

  // Lắng nghe đổi tab bộ lọc chung (Tháng / Ngày / Quý / Năm)
  const periodTabBtns = document.querySelectorAll(".analytics-tab-btn");
  periodTabBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      periodTabBtns.forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      syncSegmentedPillSlider(btn.closest(".analytics-filter-tabs"), false);
      const period = btn.getAttribute("data-period");
      currentAnalyticsPeriod = period;

      const groupMonth = document.getElementById("filterGroupMonth");
      const groupQuarter = document.getElementById("filterGroupQuarter");
      const groupYear = document.getElementById("filterGroupYear");

      if (groupMonth) {
        groupMonth.style.display = period === "month" ? "flex" : "none";
        if (period === "month") triggerFilterGroupAnim(groupMonth);
      }
      if (groupQuarter) {
        groupQuarter.style.display = period === "quarter" ? "flex" : "none";
        if (period === "quarter") {
          initAnalyticsInputs();
          triggerFilterGroupAnim(groupQuarter);
        }
      }
      if (groupYear) {
        groupYear.style.display = period === "year" ? "flex" : "none";
        if (period === "year") triggerFilterGroupAnim(groupYear);
      }

      loadAnalytics({ period });
      // 2 bảng nhân viên/khách hàng dùng chung bộ lọc này -> tải lại ngay khi đổi tab
      loadReports();
    });
  });

  // 9. Supplier Form
  const supplierForm = document.getElementById("supplierForm");
  if (supplierForm) {
    supplierForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(supplierForm);
      const id = fd.get("id");
      const body = {
        name: fd.get("name"),
        phone: fd.get("phone"),
        email: fd.get("email"),
        address: fd.get("address"),
        status: fd.get("status"),
      };
      try {
        if (id) {
          await api(`/suppliers/${id}`, { method: "PUT", body });
          toast("Đã cập nhật nhà cung cấp!");
        } else {
          await api("/suppliers", { method: "POST", body });
          toast("Đã thêm nhà cung cấp mới!");
        }
        supplierForm.reset();
        supplierForm.querySelector('[name="id"]').value = "";
        document.getElementById("supplierFormTitle").textContent =
          "Thông tin nhà cung cấp";
        closeFormModal("suppliersModal");
        loadSuppliers();
      } catch (err) {
        toast("Lỗi: " + err.message, "error");
      }
    });
  }

  // Lắng nghe tìm kiếm trên các bảng
  const binds = [
    ["accountSearch", (val) => renderAccountsTable(val)],
    ["staffSearch", (val) => renderStaffTable(val)],
    ["customerSearch", (val) => renderCustomersTable(val)],
    ["productSearch", () => renderProductsTable()],
    ["invoiceSearch", (val) => renderInvoicesTable(val)],
    ["promotionSearch", (val) => renderPromotionsTable(val)],
    ["orderSearch", (val) => renderOrdersTable(val)],
    ["stockSearch", (val) => renderStockTable(val)],
    ["supplierSearch", (val) => renderSuppliersTable(val)],
  ];
  const debounce = (fn, delay = 180) => {
    let timer;
    return (...args) => {
      clearTimeout(timer);
      timer = setTimeout(() => fn(...args), delay);
    };
  };
  binds.forEach(([id, fn]) => {
    const input = document.getElementById(id);
    if (input) {
      const debounced = debounce(fn, 180);
      input.addEventListener("input", (e) => debounced(e.target.value));
    }
  });

  // Lắng nghe bộ lọc trạng thái cho Tài khoản, Nhân viên, Khách hàng
  [
    ["accountStatusFilter", "accountSearch", renderAccountsTable],
    ["staffStatusFilter", "staffSearch", renderStaffTable],
    ["customerStatusFilter", "customerSearch", renderCustomersTable],
  ].forEach(([selectId, searchId, renderFn]) => {
    const sel = document.getElementById(selectId);
    if (sel) {
      sel.addEventListener("change", () => {
        const kw = document.getElementById(searchId)?.value || "";
        renderFn(kw);
      });
    }
  });

  // Tìm kiếm nâng cao sản phẩm: lọc tức thì, chip bỏ lọc, đổi AND/OR áp dụng lại ngay.
  const productAdvForm = document.getElementById("productAdvSearch");
  if (productAdvForm) {
    productAdvForm.addEventListener("submit", (e) => {
      e.preventDefault();
      renderProductsTable();
    });
    document
      .getElementById("productClearFilters")
      ?.addEventListener("click", () => {
        productAdvForm.reset();
        renderProductsTable();
      });
    document
      .getElementById("productFilterChips")
      ?.addEventListener("click", (e) => {
        const chip = e.target.closest(".adv-chip");
        if (chip?.dataset.filter) clearProductFilter(chip.dataset.filter);
      });
    // Giá: chỉ giữ chữ số và chèn dấu chấm hàng nghìn ngay khi gõ (VD: 1.000.000).
    document
      .getElementById("productFilterPrice")
      ?.addEventListener("input", (e) => {
        const digits = e.target.value.replace(/\D/g, "");
        e.target.value = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
      });
    document.querySelectorAll('input[name="productLogic"]').forEach((radio) => {
      radio.addEventListener("change", () => renderProductsTable());
    });
    [
      "productFilterCategory",
      "productFilterMaterial",
      "productFilterPrice",
      "productFilterStock",
      "productFilterStatus",
    ].forEach((id) => {
      document
        .getElementById(id)
        ?.addEventListener("change", () => renderProductsTable());
    });
  }

  // Nút Thêm mới (reset form và mở khung modal)
  document.querySelectorAll("[data-add]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const type = btn.getAttribute("data-add");
      const form =
        document.querySelector(`form#${type.replace(/s$/, "")}Form`) ||
        document.getElementById(`${type}Form`);
      if (form) {
        form.reset();
        const idInp = form.querySelector('[name="id"]');
        if (idInp) idInp.value = "";
        // Khi thêm mới, trạng thái cố định, không cho chỉnh
        if (type === "staff" || type === "customers") {
          const statusSel = form.querySelector('[name="status"]');
          if (statusSel) statusSel.disabled = true;
        }
        if (type === "accounts") {
          const roleSel = form.querySelector('[name="role"]');
          const statusSel = form.querySelector('[name="status"]');
          if (roleSel) {
            roleSel.disabled = false;
            roleSel.value = "SALES_STAFF"; // CUSTOMER cannot be created from this form.
          }
          if (statusSel) {
            statusSel.value = "Hoạt động";
            statusSel.disabled = true;
          }
        }
      }
      // Tiêu đề nằm ở modal-header, ngoài form
      const title = document.querySelector(
        `#${type}Modal .admin-modal-header h3`,
      );
      if (title) {
        const typeNames = {
          accounts: "Thêm tài khoản mới",
          staff: "Thêm nhân viên",
          customers: "Thêm khách hàng",
          products: "Thêm sản phẩm",
          promotions: "Tạo chương trình ưu đãi",
          stock: "Phiếu nhập kho mới",
          suppliers: "Thêm nhà cung cấp",
        };
        title.textContent = typeNames[type] || "Thêm mới";
      }
      if (type === "promotions") {
        if (window.initPromotionFormForCreate)
          window.initPromotionFormForCreate();
      }
      if (type === "products") {
        selectedProductId = null;
        document
          .querySelectorAll("#productsTable .admin-row.selected-row")
          .forEach((r) => r.classList.remove("selected-row"));
        populateProductNameSelect("", true);
        updateProductVariantSelect(null);
        const statusWrap = document.getElementById("productStatusWrap");
        const statusSel = document.getElementById("productStatusSelect");
        if (statusSel) statusSel.value = "Đang mở bán";
        if (statusWrap) statusWrap.style.display = "none";
        setProductImagePreview("");
        if (productImageFileInput) productImageFileInput.value = "";
        const prodTitle = document.getElementById("productFormTitle");
        if (prodTitle) prodTitle.textContent = "Thêm sản phẩm";
        openProductDetail();
        return;
      }
      if (type === "stock") clearReceiptItemsForm();
      openFormModal(`${type}Modal`);
    });
  });

  // Nút Hủy / Reset
  document.querySelectorAll("[data-reset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const type = btn.getAttribute("data-reset");
      const form =
        document.querySelector(`form#${type.replace(/s$/, "")}Form`) ||
        document.getElementById(`${type}Form`);
      if (form) {
        form.reset();
        const idInp = form.querySelector('[name="id"]');
        if (idInp) idInp.value = "";
      }
      if (type === "products") {
        window.closeProductDetail();
        return;
      }
      if (type === "stock") clearReceiptItemsForm();
      closeFormModal(`${type}Modal`);
    });
  });

  // Nút đóng modal (dấu x)
  document.querySelectorAll("[data-close-modal]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const modalId = btn.getAttribute("data-close-modal");
      closeFormModal(modalId);
    });
  });

  // Đóng modal khi bấm ra ngoài nền tối
  document.querySelectorAll(".admin-modal-backdrop").forEach((backdrop) => {
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) {
        backdrop.hidden = true;
        backdrop.setAttribute("hidden", "");
      }
    });
  });

  // Đóng modal khi nhấn phím Escape
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      document.querySelectorAll(".admin-modal-backdrop").forEach((b) => {
        b.hidden = true;
        b.setAttribute("hidden", "");
      });
    }
  });

  // ---------- ÂM THANH THÔNG BÁO TỨC THÌ ----------
  function playNotificationChime() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(587.33, ctx.currentTime); // D5
      osc.frequency.setValueAtTime(880, ctx.currentTime + 0.08); // A5
      gain.gain.setValueAtTime(0.25, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.6);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.6);
    } catch {}
  }

  // ---------- KẾT NỐI THỜI GIAN THỰC (REALTIME SSE & BROADCASTCHANNEL) ----------
  const realtimeChannel =
    typeof window.BroadcastChannel !== "undefined"
      ? new BroadcastChannel("jewels_realtime")
      : null;

  function broadcast(type, data = {}) {
    if (realtimeChannel) {
      try {
        realtimeChannel.postMessage({ type, data, timestamp: Date.now() });
      } catch {}
    }
  }

  const recentRealtimeEvents = new Map();
  function handleAdminRealtime(type, data) {
    let eventKey = type;
    try {
      const idPart =
        data?.orderId ?? data?.id ?? data?.receiptId ?? data?.userId ?? "";
      const statusPart = data?.status ?? data?.action ?? data?.isActive ?? "";
      eventKey = `${type}|${idPart}|${statusPart}`;
    } catch {}
    const now = Date.now();
    const lastAt = recentRealtimeEvents.get(eventKey) || 0;
    if (now - lastAt < 2500) return;
    recentRealtimeEvents.set(eventKey, now);
    if (recentRealtimeEvents.size > 50) {
      for (const [k, ts] of recentRealtimeEvents.entries()) {
        if (now - ts >= 2500) recentRealtimeEvents.delete(k);
      }
    }
    console.log("⚡ Admin Realtime Event:", type, data);
    const refresh = (key, fn) => {
      if (permissions.includes(key)) fn();
    };

    switch (type) {
      case "ORDER_CREATED": {
        playNotificationChime();
        toast(
          `🔔 Khách vừa đặt đơn mới! #${data.orderId} - ${formatMoney(data.total)} (${data.customer || "Khách hàng"})`,
          "success",
        );
        refresh("overview", loadOverview);
        refresh("orders", loadOrders);
        refresh("stock", loadStock); // trừ kho
        break;
      }
      case "ORDER_CANCELLED": {
        toast(`⚠️ Đơn hàng #${data.orderId} đã bị khách hàng hủy!`, "error");
        refresh("overview", loadOverview);
        refresh("orders", loadOrders);
        refresh("stock", loadStock); // hoàn kho
        break;
      }
      case "ORDER_STATUS_CHANGED": {
        refresh("orders", loadOrders);
        refresh("overview", loadOverview);
        break;
      }
      case "PRODUCT_CHANGED": {
        refresh("products", loadProducts);
        refresh("overview", loadOverview);
        break;
      }
      case "STOCK_CHANGED": {
        refresh("stock", loadStock);
        refresh("products", loadProducts);
        refresh("overview", loadOverview);
        break;
      }
      case "RECEIPT_STATUS_CHANGED": {
        refresh("stock", loadStock);
        break;
      }
      case "PROMOTION_CHANGED": {
        refresh("promotions", loadPromotions);
        break;
      }
      case "INVOICE_CHANGED": {
        refresh("invoices", loadInvoices);
        refresh("overview", loadOverview);
        break;
      }
      case "ACCOUNT_CHANGED":
      case "CUSTOMER_CHANGED":
      case "STAFF_CHANGED": {
        const myId = String(session?.userId || session?.user?.id || "")
          .trim()
          .toLowerCase();
        const myEmail = String(session?.email || session?.user?.email || "")
          .trim()
          .toLowerCase();
        const targetId = String(data?.userId || "")
          .trim()
          .toLowerCase();
        const targetEmail = String(data?.email || "")
          .trim()
          .toLowerCase();
        const isSelf =
          (targetId && myId && targetId === myId) ||
          (targetEmail && myEmail && targetEmail === myEmail);
        const isLockedEvent =
          data?.isActive === false ||
          data?.isActive === "false" ||
          data?.status === "Khóa" ||
          data?.status === "Bị khóa" ||
          data?.status === "Nghỉ việc";

        if (isSelf && isLockedEvent) {
          showAdminAccountInvalidModal();
          return;
        }
        if (isSelf) {
          // Our own roles/active flag changed: re-check access immediately.
          refreshSession().then((ok) => {
            if (!ok) return;
            applyPermissions();
            const active =
              window.location.hash.replace("#", "") || permissions[0];
            if (!permissions.includes(active)) switchTab(permissions[0]);
          });
        }
        if (permissions.includes("accounts")) loadAccounts();
        if (permissions.includes("staff")) loadStaff();
        if (permissions.includes("customers")) loadCustomers();
        break;
      }
    }
  }

  // 1. Lắng nghe tab Client cùng trình duyệt qua BroadcastChannel
  if (realtimeChannel) {
    realtimeChannel.onmessage = (event) => {
      const { type, data } = event.data || {};
      if (type) handleAdminRealtime(type, data);
    };
  }

  // 2. Lắng nghe server qua SSE (Server-Sent Events)
  function initAdminSse() {
    try {
      const es = new EventSource("/api/realtime/events");
      es.onmessage = (e) => {
        try {
          const payload = JSON.parse(e.data);
          if (payload.type === "CONNECTED") {
            if (payload.instanceId && session) {
              session.serverInstance = payload.instanceId;
            }
          } else if (payload.type) {
            handleAdminRealtime(payload.type, payload.data);
          }
        } catch {}
      };
      es.onerror = () => {
        es.close();
        setTimeout(initAdminSse, 4000);
      };
    } catch {}
  }
  initAdminSse();

  // 3. Dự phòng kiểm tra phiên trực tiếp (khi SSE bị gián đoạn hoặc chuyển tab quay lại)
  let adminSessionCheckInFlight = false;
  async function checkAdminSessionActive() {
    if (
      adminSessionCheckInFlight ||
      !session?.token ||
      document.getElementById("adminAccountInvalidOverlay")
    ) {
      return;
    }
    adminSessionCheckInFlight = true;
    try {
      const res = await fetch("/api/admin/auth/me", {
        headers: { Authorization: "Bearer " + session.token },
      });
      if (res.status === 401 || res.status === 403) {
        const errData = await res.json().catch(() => ({}));
        if (errData.isLocked || errData.code === "ACCOUNT_LOCKED") {
          showAdminAccountInvalidModal();
        } else {
          logoutNow();
        }
      }
    } catch {
      // Bỏ qua lỗi mạng tạm thời
    } finally {
      adminSessionCheckInFlight = false;
    }
  }
  setInterval(() => {
    if (document.visibilityState === "visible") checkAdminSessionActive();
  }, 4000);
  window.addEventListener("focus", checkAdminSessionActive);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") checkAdminSessionActive();
  });

  // Khởi động: lấy quyền trực tiếp từ DB, lọc UI, rồi mở tab hợp lệ đầu tiên.
  async function boot() {
    const ok = await refreshSession();
    if (!ok && !sessionStorage.getItem(ADMIN_SESSION_KEY)) return;
    applyPermissions();
    const requested = window.location.hash.replace("#", "") || permissions[0];
    switchTab(requested);
    if (
      permissions.includes("promotions") &&
      requested !== "promotions" &&
      !requested.startsWith("promotions-")
    ) {
      api("/promotions")
        .then((list) => {
          if (!Array.isArray(list)) return;
          state.promotions = list;
          const cnt = (t) =>
            list.filter((p) => matchesPromoTypeFilter(p, t)).length;
          const np = document.getElementById("navCountPromoProduct");
          const ni = document.getElementById("navCountPromoInvoice");
          const nv = document.getElementById("navCountPromoVoucher");
          const nc = document.getElementById("navCountPromoCombo");
          if (np) np.textContent = cnt("product");
          if (ni) ni.textContent = cnt("invoice");
          if (nv) nv.textContent = cnt("voucher");
          if (nc) nc.textContent = cnt("combo");
        })
        .catch(() => {});
    }
  }
  boot();
  window.addEventListener("popstate", () => {
    const h = window.location.hash.replace("#", "") || permissions[0];
    switchTab(h);
  });
})();
