const state = {
  data: null,
  selectedRequestId: null,
  statusFilter: "all",
  currentUser: localStorage.getItem("procureCurrentUser") || "",
  currentRole: localStorage.getItem("procureCurrentRole") || "",
  notifTypeFilter: "",
  notifDropdownOpen: false
};

const els = {
  stats: document.querySelector("#stats"),
  statusFilter: document.querySelector("#statusFilter"),
  requestList: document.querySelector("#requestList"),
  requestDetail: document.querySelector("#requestDetail"),
  selectedHint: document.querySelector("#selectedHint"),
  orderList: document.querySelector("#orderList"),
  eventList: document.querySelector("#eventList"),
  requestForm: document.querySelector("#requestForm"),
  departmentSelect: document.querySelector("#departmentSelect"),
  refreshBtn: document.querySelector("#refreshBtn"),
  toast: document.querySelector("#toast"),
  notifBellBtn: document.querySelector("#notifBellBtn"),
  notifBadge: document.querySelector("#notifBadge"),
  notifDropdown: document.querySelector("#notifDropdown"),
  notifList: document.querySelector("#notifList"),
  notifTypeFilter: document.querySelector("#notifTypeFilter"),
  markAllReadBtn: document.querySelector("#markAllReadBtn"),
  delegateForm: document.querySelector("#delegateForm"),
  delegateList: document.querySelector("#delegateList"),
  currentUserForm: document.querySelector("#currentUserForm"),
  currentUserInput: document.querySelector("#currentUserInput"),
  currentRoleSelect: document.querySelector("#currentRoleSelect")
};

const statusClass = {
  quote_pending: "warning",
  pending_approval: "warning",
  approved: "blue",
  ordered: "blue",
  partially_received: "warning",
  received: "",
  exception: "danger",
  rejected: "danger"
};

const notifTypeLabels = {
  approval_submit: "待审批",
  approval_result: "审批结果",
  partial_receive: "收货登记",
  exception_register: "异常登记"
};

function money(value) {
  return new Intl.NumberFormat("zh-CN", {
    style: "currency",
    currency: "CNY",
    maximumFractionDigits: 0
  }).format(Number(value || 0));
}

function dateText(value) {
  if (!value) return "-";
  return new Date(value).toLocaleString("zh-CN", { hour12: false });
}

function toast(message) {
  els.toast.textContent = message;
  els.toast.classList.add("show");
  window.clearTimeout(toast.timer);
  toast.timer = window.setTimeout(() => els.toast.classList.remove("show"), 2200);
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    headers: { "Content-Type": "application/json" },
    ...options
  });
  const payload = await response.json();
  if (!response.ok) {
    throw new Error(payload.error || "请求失败");
  }
  return payload;
}

async function load() {
  state.data = await api("/api/bootstrap");
  if (!state.selectedRequestId && state.data.requests.length) {
    state.selectedRequestId = state.data.requests[0].id;
  }
  if (!state.data.requests.some((item) => item.id === state.selectedRequestId)) {
    state.selectedRequestId = state.data.requests[0]?.id || null;
  }
  render();
}

function replaceData(payload) {
  state.data = payload;
  if (!state.data.requests.some((item) => item.id === state.selectedRequestId)) {
    state.selectedRequestId = state.data.requests[0]?.id || null;
  }
  render();
}

function render() {
  renderStatusFilter();
  renderDepartments();
  renderStats();
  renderRequests();
  renderDetail();
  renderOrders();
  renderEvents();
  renderNotifications();
  renderDelegates();
  renderCurrentUserForm();
}

function renderStatusFilter() {
  const current = els.statusFilter.value || state.statusFilter;
  const entries = Object.entries(state.data.statusLabels);
  els.statusFilter.innerHTML = `<option value="all">全部状态</option>${entries
    .map(([value, label]) => `<option value="${value}">${label}</option>`)
    .join("")}`;
  els.statusFilter.value = current;
}

function renderDepartments() {
  els.departmentSelect.innerHTML = state.data.departments.map((item) => `<option value="${item}">${item}</option>`).join("");
}

function renderStats() {
  const stats = state.data.stats;
  els.stats.innerHTML = [
    ["申请总数", stats.totalRequests],
    ["待审批", stats.pendingApproval],
    ["待收货采购单", stats.pendingReceive],
    ["未关闭异常", stats.exceptionCount],
    ["已下单金额", money(stats.orderedAmount)]
  ]
    .map(([label, value]) => `<div class="stat"><span>${label}</span><strong>${value}</strong></div>`)
    .join("");
}

function filteredRequests() {
  if (state.statusFilter === "all") return state.data.requests;
  return state.data.requests.filter((request) => request.status === state.statusFilter);
}

function renderRequests() {
  const requests = filteredRequests();
  if (!requests.length) {
    els.requestList.innerHTML = `<div class="empty">没有符合条件的采购申请</div>`;
    return;
  }
  els.requestList.innerHTML = requests
    .map((request) => {
      const selected = request.id === state.selectedRequestId ? " active" : "";
      return `
        <article class="request-card${selected}" data-request-id="${request.id}">
          <h3>${request.itemName}</h3>
          <div class="request-meta">
            <span class="badge ${statusClass[request.status] || ""}">${request.statusLabel}</span>
            <span>${request.requestNo}</span>
            <span>${request.department}</span>
            <span>预算 ${money(request.budget)}</span>
            <span>需用 ${request.neededDate}</span>
          </div>
        </article>
      `;
    })
    .join("");
}

function selectedRequest() {
  return state.data.requests.find((request) => request.id === state.selectedRequestId);
}

function renderDetail() {
  const request = selectedRequest();
  if (!request) {
    els.selectedHint.textContent = "";
    els.requestDetail.className = "detail-empty";
    els.requestDetail.textContent = "请选择一条采购申请";
    return;
  }
  els.selectedHint.textContent = request.requestNo;
  els.requestDetail.className = "detail-body";
  els.requestDetail.innerHTML = `
    <div class="summary-grid">
      <div class="summary-item"><span>申请人</span><strong>${request.requester}</strong></div>
      <div class="summary-item"><span>数量</span><strong>${request.quantity}</strong></div>
      <div class="summary-item"><span>预算</span><strong>${money(request.budget)}</strong></div>
      <div class="summary-item"><span>品类</span><strong>${request.category}</strong></div>
      <div class="summary-item"><span>需用日期</span><strong>${request.neededDate}</strong></div>
      <div class="summary-item"><span>状态</span><strong>${request.statusLabel}</strong></div>
    </div>
    <p>${request.reason}</p>
    ${renderQuotes(request)}
    ${renderQuoteForm(request)}
    ${renderApprovals(request)}
  `;
}

function renderQuotes(request) {
  const quoteCards = request.quotes.length
    ? request.quotes
        .map((quote) => {
          const isSelected = quote.id === request.selectedQuoteId;
          return `
            <article class="quote-card ${isSelected ? "selected" : ""}">
              <div class="quote-head">
                <div>
                  <h4>${quote.supplier?.name || "未知供应商"}</h4>
                  <div class="quote-meta">
                    <span>单价 ${money(quote.unitPrice)}</span>
                    <span>合计 ${money(quote.totalAmount)}</span>
                    <span>${quote.leadDays} 天交付</span>
                    <span>${quote.warranty}</span>
                  </div>
                </div>
                <span class="badge ${isSelected ? "" : "blue"}">${isSelected ? "已选定" : `评分 ${quote.supplier?.rating || "-"}`}</span>
              </div>
              <div class="quote-actions">
                <button class="secondary" data-action="selectQuote" data-quote-id="${quote.id}" ${request.orderId ? "disabled" : ""}>选定报价</button>
              </div>
            </article>
          `;
        })
        .join("")
    : `<div class="empty">还没有供应商报价</div>`;
  return `
    <div class="section-title"><h3>供应商报价</h3></div>
    <div class="quote-list">${quoteCards}</div>
  `;
}

function renderQuoteForm(request) {
  const canQuote = ["quote_pending", "pending_approval", "rejected"].includes(request.status);
  if (!canQuote) return "";
  return `
    <form class="inline-form" data-form="quote">
      <label>
        <span>供应商</span>
        <select name="supplierId" required>
          ${state.data.suppliers.map((supplier) => `<option value="${supplier.id}">${supplier.name}</option>`).join("")}
        </select>
      </label>
      <label>
        <span>单价</span>
        <input name="unitPrice" type="number" min="1" required />
      </label>
      <label>
        <span>交付天数</span>
        <input name="leadDays" type="number" min="1" required />
      </label>
      <label>
        <span>质保</span>
        <input name="warranty" required placeholder="如 一年质保" />
      </label>
      <label class="full">
        <span>备注</span>
        <textarea name="note" rows="2"></textarea>
      </label>
      <button class="full" type="submit">追加报价</button>
    </form>
  `;
}

function renderApprovals(request) {
  const approvals = request.approvals.length
    ? request.approvals
        .map(
          (approval) => `
          <div class="approval-card">
            <strong>${approval.role}：${approval.decision === "approved" ? "通过" : "驳回"}</strong>
            <div class="quote-meta">
              <span>${approval.approver}</span>
              <span>${dateText(approval.createdAt)}</span>
              <span>${approval.note || "无备注"}</span>
            </div>
          </div>
        `
        )
        .join("")
    : `<div class="empty">还没有审批记录</div>`;
  const canApprove = request.status === "pending_approval";
  return `
    <div class="section-title"><h3>审批记录</h3></div>
    <div class="approval-list">${approvals}</div>
    ${
      canApprove
        ? `
      <form class="inline-form" data-form="approval">
        <label>
          <span>审批角色</span>
          <select name="role">
            <option value="部门负责人">部门负责人</option>
            <option value="财务审核">财务审核</option>
          </select>
        </label>
        <label>
          <span>审批人</span>
          <input name="approver" required placeholder="姓名" />
        </label>
        <label>
          <span>意见</span>
          <select name="decision">
            <option value="approved">通过</option>
            <option value="rejected">驳回</option>
          </select>
        </label>
        <label>
          <span>备注</span>
          <input name="note" placeholder="可选" />
        </label>
        <button class="full" type="submit">提交审批</button>
      </form>
    `
        : ""
    }
  `;
}

function renderOrders() {
  if (!state.data.orders.length) {
    els.orderList.innerHTML = `<div class="empty">还没有采购单</div>`;
    return;
  }
  els.orderList.innerHTML = state.data.orders
    .map((order) => {
      const percent = Math.round((order.receivedQuantity / order.quantity) * 100);
      const canReceive = ["ordered", "partially_received"].includes(order.status);
      return `
        <article class="order-card" data-order-id="${order.id}">
          <div class="order-head">
            <div>
              <h3>${order.orderNo}</h3>
              <div class="order-meta">
                <span>${order.request?.itemName || "-"}</span>
                <span>${order.supplier?.name || "-"}</span>
                <span>${money(order.totalAmount)}</span>
              </div>
            </div>
            <span class="badge ${statusClass[order.status] || ""}">${state.data.statusLabels[order.status] || order.status}</span>
          </div>
          <div class="progress"><span style="width:${percent}%"></span></div>
          <div class="order-meta"><span>已收 ${order.receivedQuantity}/${order.quantity}</span><span>更新时间 ${dateText(order.updatedAt)}</span></div>
          ${
            canReceive
              ? `
              <form class="inline-form" data-form="receive">
                <label><span>收货数量</span><input name="quantity" type="number" min="1" max="${order.quantity - order.receivedQuantity}" required /></label>
                <label><span>验收人</span><input name="inspector" required /></label>
                <label class="full"><span>备注</span><input name="note" /></label>
                <button class="full" type="submit">登记收货</button>
              </form>
            `
              : ""
          }
          <form class="inline-form" data-form="exception">
            <label><span>异常类型</span><input name="type" required placeholder="如 少发、破损、延期" /></label>
            <label><span>负责人</span><input name="owner" required /></label>
            <label class="full"><span>异常说明</span><textarea name="description" rows="2" required></textarea></label>
            <button class="full warning" type="submit">登记异常</button>
          </form>
        </article>
      `;
    })
    .join("");
}

function renderEvents() {
  els.eventList.innerHTML = state.data.events
    .map(
      (event) => `
      <div class="event-item">
        ${event.message}
        <time>${dateText(event.createdAt)}</time>
      </div>
    `
    )
    .join("");
}

function getVisibleNotifications() {
  if (!state.data || !state.data.notifications) return [];
  let list = state.data.notifications;
  if (state.currentUser) {
    list = list.filter((n) => {
      if (n.recipient === state.currentUser) return true;
      if (n.recipientRole === state.currentRole || !state.currentRole) {
        if (!n.recipient && n.recipientRole) return true;
        if (n.recipient === state.currentUser) return true;
      }
      if (state.currentRole && n.recipientRole === state.currentRole && !n.recipient) return true;
      return false;
    });
  } else if (state.currentRole) {
    list = list.filter((n) => n.recipientRole === state.currentRole);
  }
  if (state.notifTypeFilter) {
    list = list.filter((n) => n.type === state.notifTypeFilter);
  }
  return list;
}

function getUnreadCount() {
  return getVisibleNotifications().filter((n) => !n.isRead).length;
}

function renderNotifications() {
  if (!state.data) return;
  const unread = getUnreadCount();
  els.notifBadge.textContent = unread > 0 ? (unread > 99 ? "99+" : unread) : "";
  els.notifBadge.style.display = unread > 0 ? "" : "none";

  const list = getVisibleNotifications();
  if (!list.length) {
    els.notifList.innerHTML = `<div class="empty">暂无通知</div>`;
    return;
  }
  els.notifList.innerHTML = list
    .map(
      (n) => `
      <div class="notif-item${n.isRead ? " read" : ""}" data-notif-id="${n.id}" data-target-type="${n.targetType}" data-target-id="${n.targetId}">
        <div class="notif-item-head">
          <span class="badge ${n.type === "exception_register" ? "danger" : n.type === "approval_submit" ? "warning" : n.type === "approval_result" ? "blue" : ""}">${notifTypeLabels[n.type] || n.type}</span>
          <span class="notif-time">${dateText(n.createdAt)}</span>
        </div>
        <div class="notif-title">${n.title}</div>
        <div class="notif-msg">${n.message}</div>
        <div class="notif-meta">
          <span>${n.delegateFor ? `代 ${n.delegateFor}` : ""} ${n.recipientRole ? `→ ${n.recipientRole}` : ""} ${n.recipient ? `→ ${n.recipient}` : ""}</span>
          <button class="secondary small toggle-read-btn" data-notif-id="${n.id}">${n.isRead ? "标为未读" : "标为已读"}</button>
        </div>
      </div>
    `
    )
    .join("");
}

function renderDelegates() {
  if (!state.data || !state.data.delegates) return;
  const delegates = state.data.delegates;
  if (!delegates.length) {
    els.delegateList.innerHTML = `<div class="empty">暂无代理设置</div>`;
    return;
  }
  els.delegateList.innerHTML = delegates
    .map(
      (d) => `
      <div class="delegate-item">
        <div class="delegate-info">
          <strong>${d.principal}</strong>
          <span class="badge blue">${d.principalRole}</span>
          <span>→</span>
          <strong>${d.agent}</strong>
          <span class="muted">${d.startDate} ~ ${d.endDate}</span>
        </div>
        <button class="secondary small" data-action="deleteDelegate" data-delegate-id="${d.id}">删除</button>
      </div>
    `
    )
    .join("");
}

function renderCurrentUserForm() {
  if (state.currentUser) {
    els.currentUserInput.value = state.currentUser;
  }
  if (state.currentRole) {
    els.currentRoleSelect.value = state.currentRole;
  }
}

function formPayload(form) {
  const formData = new FormData(form);
  return Object.fromEntries(formData.entries());
}

els.requestList.addEventListener("click", (event) => {
  const card = event.target.closest("[data-request-id]");
  if (!card) return;
  state.selectedRequestId = card.dataset.requestId;
  render();
});

els.statusFilter.addEventListener("change", (event) => {
  state.statusFilter = event.target.value;
  renderRequests();
});

els.refreshBtn.addEventListener("click", async () => {
  await load();
  toast("数据已刷新");
});

els.requestForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    const payload = formPayload(event.currentTarget);
    const data = await api("/api/requests", { method: "POST", body: JSON.stringify(payload) });
    event.currentTarget.reset();
    replaceData(data);
    toast("采购申请已提交");
  } catch (error) {
    toast(error.message);
  }
});

els.requestDetail.addEventListener("click", async (event) => {
  const selectButton = event.target.closest("[data-action='selectQuote']");
  if (!selectButton) return;
  const request = selectedRequest();
  try {
    const data = await api(`/api/requests/${request.id}/select-quote`, {
      method: "POST",
      body: JSON.stringify({ quoteId: selectButton.dataset.quoteId })
    });
    replaceData(data);
    toast("已选定报价");
  } catch (error) {
    toast(error.message);
  }
});

els.requestDetail.addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.target;
  const request = selectedRequest();
  try {
    const payload = formPayload(form);
    const endpoint =
      form.dataset.form === "quote" ? `/api/requests/${request.id}/quotes` : `/api/requests/${request.id}/approve`;
    const data = await api(endpoint, { method: "POST", body: JSON.stringify(payload) });
    replaceData(data);
    toast(form.dataset.form === "quote" ? "报价已保存" : "审批已提交");
  } catch (error) {
    toast(error.message);
  }
});

els.orderList.addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.target;
  const card = form.closest("[data-order-id]");
  const orderId = card.dataset.orderId;
  const endpoint = form.dataset.form === "receive" ? `/api/orders/${orderId}/receive` : `/api/orders/${orderId}/exception`;
  try {
    const data = await api(endpoint, { method: "POST", body: JSON.stringify(formPayload(form)) });
    replaceData(data);
    toast(form.dataset.form === "receive" ? "收货已登记" : "异常已登记");
  } catch (error) {
    toast(error.message);
  }
});

els.notifBellBtn.addEventListener("click", (event) => {
  event.stopPropagation();
  state.notifDropdownOpen = !state.notifDropdownOpen;
  els.notifDropdown.classList.toggle("open", state.notifDropdownOpen);
});

document.addEventListener("click", (event) => {
  if (state.notifDropdownOpen && !els.notifDropdown.contains(event.target) && event.target !== els.notifBellBtn) {
    state.notifDropdownOpen = false;
    els.notifDropdown.classList.remove("open");
  }
});

els.notifTypeFilter.addEventListener("change", (event) => {
  state.notifTypeFilter = event.target.value;
  renderNotifications();
});

els.markAllReadBtn.addEventListener("click", async () => {
  try {
    const recipient = state.currentUser || "";
    const recipientRole = state.currentRole || "";
    await api("/api/notifications/read-all", {
      method: "POST",
      body: JSON.stringify({ recipient, recipientRole })
    });
    state.data.notifications.forEach((n) => {
      const matchRecipient = recipient && n.recipient === recipient;
      const matchRole = recipientRole && n.recipientRole === recipientRole;
      const matchDelegate = recipient && n.delegateFor === recipient;
      if (matchRecipient || matchRole || matchDelegate) {
        n.isRead = true;
      }
    });
    renderNotifications();
    toast("已全部标为已读");
  } catch (error) {
    toast(error.message);
  }
});

els.notifList.addEventListener("click", async (event) => {
  const toggleBtn = event.target.closest(".toggle-read-btn");
  if (toggleBtn) {
    event.stopPropagation();
    const notifId = toggleBtn.dataset.notifId;
    try {
      const updated = await api(`/api/notifications/${notifId}/toggle-read`, { method: "POST" });
      const localNotif = state.data.notifications.find((n) => n.id === notifId);
      if (localNotif) {
        localNotif.isRead = updated.isRead;
      }
      renderNotifications();
    } catch (error) {
      toast(error.message);
    }
    return;
  }
  const notifItem = event.target.closest(".notif-item");
  if (!notifItem) return;
  const notifId = notifItem.dataset.notifId;
  const targetType = notifItem.dataset.targetType;
  const targetId = notifItem.dataset.targetId;
  let requestId = null;
  if (targetType === "request") {
    requestId = targetId;
  } else if (targetType === "order") {
    const request = state.data.requests.find((r) => r.orderId === targetId);
    if (request) {
      requestId = request.id;
    }
  }
  try {
    const updated = await api(`/api/notifications/${notifId}/read`, { method: "POST" });
    const localNotif = state.data.notifications.find((n) => n.id === notifId);
    if (localNotif) {
      localNotif.isRead = true;
    }
  } catch (_) {}
  state.notifDropdownOpen = false;
  els.notifDropdown.classList.remove("open");
  if (requestId) {
    state.selectedRequestId = requestId;
    render();
    renderNotifications();
    setTimeout(() => {
      const requestCard = els.requestList.querySelector(`[data-request-id="${requestId}"]`);
      if (requestCard) {
        requestCard.scrollIntoView({ behavior: "smooth", block: "center" });
      }
      els.requestDetail.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 100);
  } else {
    renderNotifications();
  }
});

els.delegateForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    const payload = formPayload(event.currentTarget);
    await api("/api/delegates", { method: "POST", body: JSON.stringify(payload) });
    event.currentTarget.reset();
    await load();
    toast("代理设置已添加");
  } catch (error) {
    toast(error.message);
  }
});

els.delegateList.addEventListener("click", async (event) => {
  const btn = event.target.closest("[data-action='deleteDelegate']");
  if (!btn) return;
  try {
    await api(`/api/delegates/${btn.dataset.delegateId}`, { method: "DELETE" });
    await load();
    toast("代理设置已删除");
  } catch (error) {
    toast(error.message);
  }
});

els.currentUserForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const payload = formPayload(event.currentTarget);
  state.currentUser = payload.currentUser || "";
  state.currentRole = payload.currentRole || "";
  localStorage.setItem("procureCurrentUser", state.currentUser);
  localStorage.setItem("procureCurrentRole", state.currentRole);
  renderNotifications();
  toast(`已切换用户：${state.currentUser || "未设置"}${state.currentRole ? `（${state.currentRole}）` : ""}`);
});

load().catch((error) => toast(error.message));
