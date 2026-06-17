const http = require("http");
const fs = require("fs");
const path = require("path");
const { URL } = require("url");

const PORT = Number(process.env.PORT || 5192);
const ROOT = path.resolve(__dirname, "..");
const FRONTEND_DIR = path.join(ROOT, "frontend");
const DATA_FILE = path.join(__dirname, "data.json");

const STATUS_LABELS = {
  quote_pending: "待报价",
  pending_approval: "待审批",
  approved: "已审批",
  ordered: "已下单",
  partially_received: "部分收货",
  received: "已收货",
  exception: "有异常",
  rejected: "已驳回"
};

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8"
};

process.on("uncaughtException", (error) => {
  console.error("Uncaught Exception:", error);
});

process.on("unhandledRejection", (reason, promise) => {
  console.error("Unhandled Rejection at:", promise, "reason:", reason);
});

function readStore() {
  return JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
}

function writeStore(store) {
  fs.writeFileSync(DATA_FILE, `${JSON.stringify(store, null, 2)}\n`, "utf8");
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(body);
}

function sendError(res, statusCode, message, details) {
  sendJson(res, statusCode, { error: message, details });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 1_000_000) {
        reject(new Error("请求内容过大"));
        req.destroy();
      }
    });
    req.on("end", () => {
      if (!body) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(body));
      } catch (error) {
        reject(new Error("请求体不是有效 JSON"));
      }
    });
    req.on("error", reject);
  });
}

function nextId(store, key, prefix) {
  store.counters[key] = (store.counters[key] || 0) + 1;
  return `${prefix}-${String(store.counters[key]).padStart(3, "0")}`;
}

function todayStamp() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}${m}${d}`;
}

function addEvent(store, targetType, targetId, message) {
  store.events.unshift({
    id: nextId(store, "event", "evt"),
    targetType,
    targetId,
    message,
    createdAt: new Date().toISOString()
  });
  store.events = store.events.slice(0, 60);
}

function requireFields(payload, fields) {
  const missing = fields.filter((field) => payload[field] === undefined || payload[field] === null || payload[field] === "");
  if (missing.length) {
    return `缺少字段：${missing.join("、")}`;
  }
  return "";
}

function findRequest(store, requestId) {
  return store.requests.find((request) => request.id === requestId);
}

function findOrder(store, orderId) {
  return store.orders.find((order) => order.id === orderId);
}

function supplierById(store, supplierId) {
  return store.suppliers.find((supplier) => supplier.id === supplierId);
}

function quoteTotal(request, quote) {
  return Number(request.quantity) * Number(quote.unitPrice);
}

function decorateRequest(store, request) {
  const quotes = store.quotes
    .filter((quote) => quote.requestId === request.id)
    .map((quote) => ({
      ...quote,
      supplier: supplierById(store, quote.supplierId),
      totalAmount: quoteTotal(request, quote)
    }));
  const selectedQuote = quotes.find((quote) => quote.id === request.selectedQuoteId) || null;
  const approvals = store.approvals.filter((approval) => approval.requestId === request.id);
  const order = request.orderId ? store.orders.find((item) => item.id === request.orderId) : null;
  return {
    ...request,
    statusLabel: STATUS_LABELS[request.status] || request.status,
    quotes,
    selectedQuote,
    approvals,
    order
  };
}

function decorateOrder(store, order) {
  const request = findRequest(store, order.requestId);
  const supplier = supplierById(store, order.supplierId);
  return {
    ...order,
    request,
    supplier,
    receipts: store.receipts.filter((receipt) => receipt.orderId === order.id),
    exceptions: store.exceptions.filter((item) => item.orderId === order.id)
  };
}

function buildStats(store) {
  const amountByStatus = store.requests.reduce((acc, request) => {
    const selected = store.quotes.find((quote) => quote.id === request.selectedQuoteId);
    const amount = selected ? quoteTotal(request, selected) : 0;
    acc[request.status] = (acc[request.status] || 0) + amount;
    return acc;
  }, {});
  const pendingApproval = store.requests.filter((request) => request.status === "pending_approval").length;
  const pendingReceive = store.orders.filter((order) => ["ordered", "partially_received"].includes(order.status)).length;
  const exceptionCount = store.exceptions.filter((item) => item.status === "open").length;
  const orderedAmount = store.orders.reduce((sum, order) => sum + Number(order.totalAmount), 0);
  return {
    totalRequests: store.requests.length,
    pendingApproval,
    pendingReceive,
    exceptionCount,
    orderedAmount,
    amountByStatus
  };
}

function bootstrap(store) {
  return {
    departments: store.departments,
    suppliers: store.suppliers,
    requests: store.requests.map((request) => decorateRequest(store, request)),
    orders: store.orders.map((order) => decorateOrder(store, order)),
    events: store.events,
    notifications: store.notifications,
    delegates: store.delegates,
    stats: buildStats(store),
    statusLabels: STATUS_LABELS
  };
}

function findActiveDelegates(store, principal, role) {
  const today = new Date().toISOString().slice(0, 10);
  return store.delegates.filter((d) => d.principal === principal && d.principalRole === role && d.startDate <= today && d.endDate >= today);
}

function createNotification(store, type, title, message, recipient, recipientRole, targetType, targetId) {
  const notification = {
    id: nextId(store, "notification", "ntf"),
    type,
    title,
    message,
    recipient,
    recipientRole: recipientRole || "",
    targetType,
    targetId,
    isRead: false,
    createdAt: new Date().toISOString()
  };
  store.notifications.unshift(notification);
  const today = new Date().toISOString().slice(0, 10);
  let delegates;
  if (recipient) {
    delegates = findActiveDelegates(store, recipient, recipientRole);
  } else {
    delegates = store.delegates.filter((d) => d.principalRole === recipientRole && d.startDate <= today && d.endDate >= today);
  }
  delegates.forEach((d) => {
    store.notifications.unshift({
      id: nextId(store, "notification", "ntf"),
      type,
      title: `[代] ${title}`,
      message: `${message}（代 ${d.principal} 接收）`,
      recipient: d.agent,
      recipientRole: "代理",
      targetType,
      targetId,
      isRead: false,
      delegateFor: d.principal,
      createdAt: new Date().toISOString()
    });
  });
}

function canCreateOrder(store, request) {
  const selected = store.quotes.find((quote) => quote.id === request.selectedQuoteId);
  if (!selected) {
    return false;
  }
  const approvals = store.approvals.filter((approval) => approval.requestId === request.id);
  const total = quoteTotal(request, selected);
  const requiredRoles = total >= 5000 ? ["部门负责人", "财务审核"] : ["部门负责人"];
  return requiredRoles.every((role) => approvals.some((approval) => approval.role === role && approval.decision === "approved"));
}

function createOrderIfReady(store, request) {
  if (request.orderId || !canCreateOrder(store, request)) {
    return null;
  }
  const selected = store.quotes.find((quote) => quote.id === request.selectedQuoteId);
  const orderId = nextId(store, "order", "po");
  const order = {
    id: orderId,
    orderNo: `PO-${todayStamp()}-${String(store.counters.order).padStart(3, "0")}`,
    requestId: request.id,
    supplierId: selected.supplierId,
    quantity: Number(request.quantity),
    unitPrice: Number(selected.unitPrice),
    totalAmount: quoteTotal(request, selected),
    receivedQuantity: 0,
    status: "ordered",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  request.orderId = order.id;
  request.status = "ordered";
  request.updatedAt = new Date().toISOString();
  store.orders.unshift(order);
  addEvent(store, "order", order.id, `采购单 ${order.orderNo} 已生成`);
  return order;
}

function serveStatic(req, res, pathname) {
  const safePath = pathname === "/" ? "/index.html" : pathname;
  const filePath = path.normalize(path.join(FRONTEND_DIR, safePath));
  if (!filePath.startsWith(FRONTEND_DIR)) {
    sendError(res, 403, "禁止访问该路径");
    return;
  }
  fs.readFile(filePath, (error, content) => {
    if (error) {
      sendError(res, 404, "文件不存在");
      return;
    }
    res.writeHead(200, { "Content-Type": MIME_TYPES[path.extname(filePath)] || "text/plain; charset=utf-8" });
    res.end(content);
  });
}

async function handleApi(req, res, pathname) {
  const store = readStore();

  if (req.method === "GET" && pathname === "/api/bootstrap") {
    sendJson(res, 200, bootstrap(store));
    return;
  }

  if (req.method === "GET" && pathname === "/api/delegates") {
    sendJson(res, 200, store.delegates);
    return;
  }

  if (req.method === "POST" && pathname === "/api/delegates") {
    const payload = await readBody(req);
    const missing = requireFields(payload, ["principal", "principalRole", "agent", "startDate", "endDate"]);
    if (missing) {
      sendError(res, 400, missing);
      return;
    }
    const dlg = {
      id: nextId(store, "delegate", "dlg"),
      principal: String(payload.principal).trim(),
      principalRole: String(payload.principalRole).trim(),
      agent: String(payload.agent).trim(),
      startDate: String(payload.startDate),
      endDate: String(payload.endDate),
      createdAt: new Date().toISOString()
    };
    store.delegates.push(dlg);
    writeStore(store);
    sendJson(res, 201, dlg);
    return;
  }

  const delegateDeleteMatch = pathname.match(/^\/api\/delegates\/([^/]+)$/);
  if (req.method === "DELETE" && delegateDeleteMatch) {
    const idx = store.delegates.findIndex((d) => d.id === delegateDeleteMatch[1]);
    if (idx === -1) {
      sendError(res, 404, "代理设置不存在");
      return;
    }
    store.delegates.splice(idx, 1);
    writeStore(store);
    sendJson(res, 200, { ok: true });
    return;
  }

  const notifReadMatch = pathname.match(/^\/api\/notifications\/([^/]+)\/read$/);
  if (req.method === "POST" && notifReadMatch) {
    const notif = store.notifications.find((n) => n.id === notifReadMatch[1]);
    if (!notif) {
      sendError(res, 404, "通知不存在");
      return;
    }
    notif.isRead = true;
    writeStore(store);
    sendJson(res, 200, notif);
    return;
  }

  const notifUnreadMatch = pathname.match(/^\/api\/notifications\/([^/]+)\/unread$/);
  if (req.method === "POST" && notifUnreadMatch) {
    const notif = store.notifications.find((n) => n.id === notifUnreadMatch[1]);
    if (!notif) {
      sendError(res, 404, "通知不存在");
      return;
    }
    notif.isRead = false;
    writeStore(store);
    sendJson(res, 200, notif);
    return;
  }

  const notifToggleMatch = pathname.match(/^\/api\/notifications\/([^/]+)\/toggle-read$/);
  if (req.method === "POST" && notifToggleMatch) {
    const notif = store.notifications.find((n) => n.id === notifToggleMatch[1]);
    if (!notif) {
      sendError(res, 404, "通知不存在");
      return;
    }
    notif.isRead = !notif.isRead;
    writeStore(store);
    sendJson(res, 200, notif);
    return;
  }

  if (req.method === "POST" && pathname === "/api/notifications/read-all") {
    const payload = await readBody(req);
    const recipient = payload.recipient || "";
    const recipientRole = payload.recipientRole || "";
    if (!recipient && !recipientRole) {
      sendError(res, 400, "缺少 recipient 或 recipientRole");
      return;
    }
    let updated = 0;
    store.notifications.forEach((n) => {
      const matchRecipient = recipient && n.recipient === recipient;
      const matchRole = recipientRole && n.recipientRole === recipientRole;
      const matchDelegate = recipient && n.delegateFor === recipient;
      if (matchRecipient || matchRole || matchDelegate) {
        if (!n.isRead) {
          n.isRead = true;
          updated++;
        }
      }
    });
    writeStore(store);
    sendJson(res, 200, { ok: true, updated });
    return;
  }

  if (req.method === "GET" && pathname === "/api/notifications/unread-count") {
    const parsedUrl = new URL(req.url, `http://${req.headers.host}`);
    const recipient = parsedUrl.searchParams.get("recipient") || "";
    const recipientRole = parsedUrl.searchParams.get("recipientRole") || "";
    const count = store.notifications.filter((n) => {
      if (n.isRead) return false;
      const matchRecipient = recipient && n.recipient === recipient;
      const matchRole = recipientRole && n.recipientRole === recipientRole;
      const matchDelegate = recipient && n.delegateFor === recipient;
      return matchRecipient || matchRole || matchDelegate;
    }).length;
    sendJson(res, 200, { count });
    return;
  }

  if (req.method === "GET" && pathname === "/api/notifications") {
    const parsedUrl = new URL(req.url, `http://${req.headers.host}`);
    const recipient = parsedUrl.searchParams.get("recipient") || "";
    const recipientRole = parsedUrl.searchParams.get("recipientRole") || "";
    const type = parsedUrl.searchParams.get("type") || "";
    let list = store.notifications;
    if (recipient || recipientRole) {
      list = list.filter((n) => {
        const matchRecipient = recipient && n.recipient === recipient;
        const matchRole = recipientRole && n.recipientRole === recipientRole;
        const matchDelegate = recipient && n.delegateFor === recipient;
        return matchRecipient || matchRole || matchDelegate;
      });
    }
    if (type) {
      list = list.filter((n) => n.type === type);
    }
    sendJson(res, 200, list);
    return;
  }

  if (req.method === "POST" && pathname === "/api/requests") {
    const payload = await readBody(req);
    const missing = requireFields(payload, ["itemName", "category", "department", "requester", "quantity", "budget", "neededDate", "reason"]);
    if (missing) {
      sendError(res, 400, missing);
      return;
    }
    const requestId = nextId(store, "request", "req");
    const request = {
      id: requestId,
      requestNo: `PR-${todayStamp()}-${String(store.counters.request).padStart(3, "0")}`,
      itemName: String(payload.itemName).trim(),
      category: String(payload.category).trim(),
      department: String(payload.department).trim(),
      requester: String(payload.requester).trim(),
      quantity: Number(payload.quantity),
      budget: Number(payload.budget),
      neededDate: String(payload.neededDate),
      reason: String(payload.reason).trim(),
      status: "quote_pending",
      selectedQuoteId: null,
      orderId: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    if (!Number.isFinite(request.quantity) || request.quantity <= 0 || !Number.isFinite(request.budget) || request.budget <= 0) {
      sendError(res, 400, "数量和预算必须大于 0");
      return;
    }
    store.requests.unshift(request);
    addEvent(store, "request", request.id, `${request.requester} 提交采购申请 ${request.requestNo}`);
    writeStore(store);
    sendJson(res, 201, bootstrap(store));
    return;
  }

  const quoteMatch = pathname.match(/^\/api\/requests\/([^/]+)\/quotes$/);
  if (req.method === "POST" && quoteMatch) {
    const request = findRequest(store, quoteMatch[1]);
    if (!request) {
      sendError(res, 404, "采购申请不存在");
      return;
    }
    if (!["quote_pending", "pending_approval", "rejected"].includes(request.status)) {
      sendError(res, 409, "当前状态不能追加报价");
      return;
    }
    const payload = await readBody(req);
    const missing = requireFields(payload, ["supplierId", "unitPrice", "leadDays", "warranty"]);
    if (missing) {
      sendError(res, 400, missing);
      return;
    }
    const supplier = supplierById(store, payload.supplierId);
    if (!supplier) {
      sendError(res, 400, "供应商不存在");
      return;
    }
    const quote = {
      id: nextId(store, "quote", "quo"),
      requestId: request.id,
      supplierId: supplier.id,
      unitPrice: Number(payload.unitPrice),
      leadDays: Number(payload.leadDays),
      warranty: String(payload.warranty).trim(),
      note: String(payload.note || "").trim(),
      createdAt: new Date().toISOString()
    };
    if (!Number.isFinite(quote.unitPrice) || quote.unitPrice <= 0 || !Number.isFinite(quote.leadDays) || quote.leadDays <= 0) {
      sendError(res, 400, "报价单价和交付天数必须大于 0");
      return;
    }
    request.status = "quote_pending";
    request.updatedAt = new Date().toISOString();
    store.quotes.unshift(quote);
    addEvent(store, "request", request.id, `${supplier.name} 为 ${request.requestNo} 提交报价`);
    writeStore(store);
    sendJson(res, 201, bootstrap(store));
    return;
  }

  const selectQuoteMatch = pathname.match(/^\/api\/requests\/([^/]+)\/select-quote$/);
  if (req.method === "POST" && selectQuoteMatch) {
    const request = findRequest(store, selectQuoteMatch[1]);
    if (!request) {
      sendError(res, 404, "采购申请不存在");
      return;
    }
    const payload = await readBody(req);
    const quote = store.quotes.find((item) => item.id === payload.quoteId && item.requestId === request.id);
    if (!quote) {
      sendError(res, 400, "报价不存在或不属于该申请");
      return;
    }
    request.selectedQuoteId = quote.id;
    request.status = "pending_approval";
    request.updatedAt = new Date().toISOString();
    store.approvals = store.approvals.filter((approval) => approval.requestId !== request.id);
    const supplier = supplierById(store, quote.supplierId);
    addEvent(store, "request", request.id, `${request.requestNo} 选定 ${supplier.name} 报价，进入审批`);
    const totalAmount = quoteTotal(request, quote);
    const requiredRoles = totalAmount >= 5000 ? ["部门负责人", "财务审核"] : ["部门负责人"];
    requiredRoles.forEach((role) => {
      createNotification(store, "approval_submit", "待审批通知", `${request.requester} 提交的采购申请 ${request.requestNo}（${request.itemName}）需要您审批`, "", role, "request", request.id);
    });
    writeStore(store);
    sendJson(res, 200, bootstrap(store));
    return;
  }

  const approveMatch = pathname.match(/^\/api\/requests\/([^/]+)\/approve$/);
  if (req.method === "POST" && approveMatch) {
    const request = findRequest(store, approveMatch[1]);
    if (!request) {
      sendError(res, 404, "采购申请不存在");
      return;
    }
    if (request.status !== "pending_approval") {
      sendError(res, 409, "只有待审批申请可以处理审批");
      return;
    }
    const payload = await readBody(req);
    const missing = requireFields(payload, ["role", "approver", "decision"]);
    if (missing) {
      sendError(res, 400, missing);
      return;
    }
    const decision = payload.decision === "rejected" ? "rejected" : "approved";
    store.approvals = store.approvals.filter((approval) => !(approval.requestId === request.id && approval.role === payload.role));
    const approval = {
      id: nextId(store, "approval", "apr"),
      requestId: request.id,
      role: String(payload.role).trim(),
      approver: String(payload.approver).trim(),
      decision,
      note: String(payload.note || "").trim(),
      createdAt: new Date().toISOString()
    };
    store.approvals.push(approval);
    if (decision === "rejected") {
      request.status = "rejected";
      request.updatedAt = new Date().toISOString();
      addEvent(store, "request", request.id, `${approval.role} 驳回 ${request.requestNo}`);
      createNotification(store, "approval_result", "审批结果通知", `您的采购申请 ${request.requestNo}（${request.itemName}）已被 ${approval.role} 驳回`, request.requester, "申请人", "request", request.id);
    } else {
      addEvent(store, "request", request.id, `${approval.role} 通过 ${request.requestNo}`);
      createNotification(store, "approval_result", "审批结果通知", `您的采购申请 ${request.requestNo}（${request.itemName}）已被 ${approval.role} 通过`, request.requester, "申请人", "request", request.id);
      createOrderIfReady(store, request);
    }
    writeStore(store);
    sendJson(res, 200, bootstrap(store));
    return;
  }

  const receiveMatch = pathname.match(/^\/api\/orders\/([^/]+)\/receive$/);
  if (req.method === "POST" && receiveMatch) {
    const order = findOrder(store, receiveMatch[1]);
    if (!order) {
      sendError(res, 404, "采购单不存在");
      return;
    }
    if (!["ordered", "partially_received"].includes(order.status)) {
      sendError(res, 409, "当前采购单不能继续收货");
      return;
    }
    const payload = await readBody(req);
    const missing = requireFields(payload, ["quantity", "inspector"]);
    if (missing) {
      sendError(res, 400, missing);
      return;
    }
    const quantity = Number(payload.quantity);
    if (!Number.isFinite(quantity) || quantity <= 0) {
      sendError(res, 400, "收货数量必须大于 0");
      return;
    }
    if (order.receivedQuantity + quantity > order.quantity) {
      sendError(res, 409, "收货数量不能超过采购数量");
      return;
    }
    const receipt = {
      id: nextId(store, "receipt", "rec"),
      orderId: order.id,
      quantity,
      inspector: String(payload.inspector).trim(),
      note: String(payload.note || "").trim(),
      createdAt: new Date().toISOString()
    };
    store.receipts.unshift(receipt);
    order.receivedQuantity += quantity;
    order.status = order.receivedQuantity === order.quantity ? "received" : "partially_received";
    order.updatedAt = new Date().toISOString();
    const request = findRequest(store, order.requestId);
    request.status = order.status;
    request.updatedAt = new Date().toISOString();
    addEvent(store, "order", order.id, `${order.orderNo} 收货 ${quantity} 件`);
    createNotification(store, "partial_receive", "收货登记通知", `采购单 ${order.orderNo} 已收货 ${quantity} 件，累计 ${order.receivedQuantity}/${order.quantity}`, "", "仓库负责人", "order", order.id);
    writeStore(store);
    sendJson(res, 200, bootstrap(store));
    return;
  }

  const exceptionMatch = pathname.match(/^\/api\/orders\/([^/]+)\/exception$/);
  if (req.method === "POST" && exceptionMatch) {
    const order = findOrder(store, exceptionMatch[1]);
    if (!order) {
      sendError(res, 404, "采购单不存在");
      return;
    }
    const payload = await readBody(req);
    const missing = requireFields(payload, ["type", "description", "owner"]);
    if (missing) {
      sendError(res, 400, missing);
      return;
    }
    const exception = {
      id: nextId(store, "exception", "exp"),
      orderId: order.id,
      type: String(payload.type).trim(),
      description: String(payload.description).trim(),
      owner: String(payload.owner).trim(),
      status: "open",
      createdAt: new Date().toISOString()
    };
    store.exceptions.unshift(exception);
    order.status = "exception";
    order.updatedAt = new Date().toISOString();
    const request = findRequest(store, order.requestId);
    request.status = "exception";
    request.updatedAt = new Date().toISOString();
    addEvent(store, "order", order.id, `${order.orderNo} 登记异常：${exception.type}`);
    createNotification(store, "exception_register", "异常登记通知", `采购单 ${order.orderNo} 登记异常：${exception.type}——${exception.description}`, request.requester, "采购员", "order", order.id);
    writeStore(store);
    sendJson(res, 201, bootstrap(store));
    return;
  }

  sendError(res, 404, "接口不存在");
}

const server = http.createServer(async (req, res) => {
  const parsedUrl = new URL(req.url, `http://${req.headers.host}`);
  try {
    if (parsedUrl.pathname.startsWith("/api/")) {
      await handleApi(req, res, parsedUrl.pathname);
      return;
    }
    serveStatic(req, res, parsedUrl.pathname);
  } catch (error) {
    sendError(res, 500, error.message || "服务异常");
  }
});

server.listen(PORT, () => {
  console.log(`rw-procure running at http://localhost:${PORT}`);
});
