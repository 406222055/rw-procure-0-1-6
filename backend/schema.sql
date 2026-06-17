CREATE TABLE suppliers (
  id VARCHAR(32) PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  contact VARCHAR(40) NOT NULL,
  phone VARCHAR(30) NOT NULL,
  category VARCHAR(60) NOT NULL,
  rating DECIMAL(3, 2) NOT NULL DEFAULT 0,
  settlement_cycle VARCHAR(20) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE purchase_requests (
  id VARCHAR(32) PRIMARY KEY,
  request_no VARCHAR(40) NOT NULL UNIQUE,
  item_name VARCHAR(160) NOT NULL,
  category VARCHAR(60) NOT NULL,
  department VARCHAR(60) NOT NULL,
  requester VARCHAR(40) NOT NULL,
  quantity INT NOT NULL CHECK (quantity > 0),
  budget DECIMAL(12, 2) NOT NULL CHECK (budget > 0),
  needed_date DATE NOT NULL,
  reason TEXT NOT NULL,
  status VARCHAR(30) NOT NULL,
  selected_quote_id VARCHAR(32),
  order_id VARCHAR(32),
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE supplier_quotes (
  id VARCHAR(32) PRIMARY KEY,
  request_id VARCHAR(32) NOT NULL,
  supplier_id VARCHAR(32) NOT NULL,
  unit_price DECIMAL(12, 2) NOT NULL CHECK (unit_price > 0),
  lead_days INT NOT NULL CHECK (lead_days > 0),
  warranty VARCHAR(120) NOT NULL,
  note TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_quote_request FOREIGN KEY (request_id) REFERENCES purchase_requests(id),
  CONSTRAINT fk_quote_supplier FOREIGN KEY (supplier_id) REFERENCES suppliers(id)
);

CREATE TABLE approvals (
  id VARCHAR(32) PRIMARY KEY,
  request_id VARCHAR(32) NOT NULL,
  role VARCHAR(40) NOT NULL,
  approver VARCHAR(40) NOT NULL,
  decision VARCHAR(20) NOT NULL CHECK (decision IN ('approved', 'rejected')),
  note TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_approval_request FOREIGN KEY (request_id) REFERENCES purchase_requests(id),
  CONSTRAINT uq_approval_role UNIQUE (request_id, role)
);

CREATE TABLE purchase_orders (
  id VARCHAR(32) PRIMARY KEY,
  order_no VARCHAR(40) NOT NULL UNIQUE,
  request_id VARCHAR(32) NOT NULL UNIQUE,
  supplier_id VARCHAR(32) NOT NULL,
  quantity INT NOT NULL CHECK (quantity > 0),
  unit_price DECIMAL(12, 2) NOT NULL CHECK (unit_price > 0),
  total_amount DECIMAL(12, 2) NOT NULL CHECK (total_amount > 0),
  received_quantity INT NOT NULL DEFAULT 0 CHECK (received_quantity >= 0),
  status VARCHAR(30) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_order_request FOREIGN KEY (request_id) REFERENCES purchase_requests(id),
  CONSTRAINT fk_order_supplier FOREIGN KEY (supplier_id) REFERENCES suppliers(id)
);

CREATE TABLE receipts (
  id VARCHAR(32) PRIMARY KEY,
  order_id VARCHAR(32) NOT NULL,
  quantity INT NOT NULL CHECK (quantity > 0),
  inspector VARCHAR(40) NOT NULL,
  note TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_receipt_order FOREIGN KEY (order_id) REFERENCES purchase_orders(id)
);

CREATE TABLE order_exceptions (
  id VARCHAR(32) PRIMARY KEY,
  order_id VARCHAR(32) NOT NULL,
  type VARCHAR(60) NOT NULL,
  description TEXT NOT NULL,
  owner VARCHAR(40) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'open',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_exception_order FOREIGN KEY (order_id) REFERENCES purchase_orders(id)
);

CREATE TABLE operation_events (
  id VARCHAR(32) PRIMARY KEY,
  target_type VARCHAR(30) NOT NULL,
  target_id VARCHAR(32) NOT NULL,
  message VARCHAR(240) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_requests_status ON purchase_requests(status);
CREATE INDEX idx_requests_department ON purchase_requests(department);
CREATE INDEX idx_quotes_request ON supplier_quotes(request_id);
CREATE INDEX idx_orders_status ON purchase_orders(status);
CREATE INDEX idx_receipts_order ON receipts(order_id);
CREATE INDEX idx_exceptions_order_status ON order_exceptions(order_id, status);

CREATE TABLE notifications (
  id VARCHAR(32) PRIMARY KEY,
  type VARCHAR(30) NOT NULL,
  title VARCHAR(120) NOT NULL,
  message TEXT NOT NULL,
  recipient VARCHAR(40) NOT NULL DEFAULT '',
  recipient_role VARCHAR(40) NOT NULL DEFAULT '',
  target_type VARCHAR(30) NOT NULL,
  target_id VARCHAR(32) NOT NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  delegate_for VARCHAR(40),
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_notifications_recipient ON notifications(recipient);
CREATE INDEX idx_notifications_role ON notifications(recipient_role);
CREATE INDEX idx_notifications_type ON notifications(type);
CREATE INDEX idx_notifications_read ON notifications(is_read);

CREATE TABLE approval_delegates (
  id VARCHAR(32) PRIMARY KEY,
  principal VARCHAR(40) NOT NULL,
  principal_role VARCHAR(40) NOT NULL,
  agent VARCHAR(40) NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_delegates_principal ON approval_delegates(principal, principal_role);
CREATE INDEX idx_delegates_agent ON approval_delegates(agent);

INSERT INTO suppliers (id, name, contact, phone, category, rating, settlement_cycle) VALUES
('sup-001', '华东办公设备有限公司', '周敏', '13800010001', '办公设备', 4.60, '月结'),
('sup-002', '青禾低温仓储服务', '林晨', '13800010002', '仓储耗材', 4.40, '半月结'),
('sup-003', '启明软件服务商', '赵颖', '13800010003', '软件服务', 4.80, '季付');
