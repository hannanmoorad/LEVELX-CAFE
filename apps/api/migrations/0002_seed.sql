-- LEVELX CAFE starter data. Safe to re-run (INSERT OR IGNORE).
-- Demo credentials (change immediately after first login):
--   owner   / Admin@123   (PIN 1234)
--   cashier / Cashier@123 (PIN 1234)

INSERT OR IGNORE INTO roles(key, name, created_at) VALUES
  ('owner','Owner / Super Admin',1767225600000),
  ('manager','Manager',1767225600000),
  ('cashier','Cashier',1767225600000);

INSERT OR IGNORE INTO role_permissions(role_key, permission) VALUES
  ('owner','pos.sell'),('owner','bills.discount.item'),('owner','bills.discount.bill'),
  ('owner','bills.discount.exceptional'),('owner','bills.void'),('owner','payments.receive'),
  ('owner','payments.void'),('owner','products.manage'),('owner','products.cost.view'),
  ('owner','inventory.manage'),('owner','customers.manage'),('owner','gaming.manage'),
  ('owner','reports.view'),('owner','reports.profit'),('owner','staff.manage'),('owner','settings.manage'),
  ('manager','pos.sell'),('manager','bills.discount.item'),('manager','bills.discount.bill'),
  ('manager','payments.receive'),('manager','products.manage'),('manager','products.cost.view'),
  ('manager','inventory.manage'),('manager','customers.manage'),('manager','gaming.manage'),
  ('manager','reports.view'),
  ('cashier','pos.sell'),('cashier','bills.discount.item'),('cashier','bills.discount.bill'),
  ('cashier','payments.receive'),('cashier','customers.manage');

INSERT OR IGNORE INTO users(id, username, name, email, password_hash, pin_hash, role_key, active, created_at) VALUES
  ('usr_owner','owner','Cafe Owner',NULL,
   'pbkdf2$210000$0f1e2d3c4b5a69788796a5b4c3d2e1f0$41a4836d4c721414290f9e7acd83b2d96675bbdb7925213ef7dbb19371dcd82e',
   'pbkdf2$100000$0f1e2d3c4b5a69788796a5b4c3d2e1f0$0a12a8de924ffe75d04274dea0d0e3b1a7aa08a4a43c116b340b9ea0c3ce638e',
   'owner',1,1767225600000),
  ('usr_cashier_1','cashier','Counter Staff',NULL,
   'pbkdf2$210000$1f2e3d4c5b6a79888796a5b4c3d2e1f0$9d73521447dc0ff131674c46041923cf45fb9e80d49a2480e068bb465d376bc2',
   'pbkdf2$100000$1f2e3d4c5b6a79888796a5b4c3d2e1f0$d2ad7a3d5b7c889357da0ff14cc917a0105acad0eb9e8773c87d25547b097471',
   'cashier',1,1767225600000);

INSERT OR IGNORE INTO payment_methods(key, name, active, sort_order) VALUES
  ('cash','Cash',1,10),('online','Online / Bank Transfer',1,20),
  ('card','Card',1,30),('other','Other',1,40);

INSERT OR IGNORE INTO categories(id, name, sort_order, active, created_at) VALUES
  ('cat_chips','CHIPS & SNACKS',10,1,1767225600000),
  ('cat_drinks','DRINKS',20,1,1767225600000),
  ('cat_food','FOOD & FAST FOOD',30,1,1767225600000),
  ('cat_custom','CUSTOM ITEMS',40,1,1767225600000);

INSERT OR IGNORE INTO products(id,name,sku,category_id,purchase_price_paisa,selling_price_paisa,stock_qty,low_stock_at,unit,active,created_at,updated_at) VALUES
  ('prd_lays','Lays','SNK-LAYS','cat_chips',6000,9000,200,20,'pkt',1,1767225600000,1767225600000),
  ('prd_kurkure','Kurkure','SNK-KUR','cat_chips',4000,6000,150,20,'pkt',1,1767225600000,1767225600000),
  ('prd_pringles','Pringles','SNK-PRI','cat_chips',26000,35000,80,10,'can',1,1767225600000,1767225600000),
  ('prd_doritos','Doritos','SNK-DOR','cat_chips',24000,32000,60,10,'pkt',1,1767225600000,1767225600000),
  ('prd_mixed','Mixed Snacks','SNK-MIX','cat_chips',8000,12000,100,15,'pkt',1,1767225600000,1767225600000),
  ('prd_redbull','Red Bull','DRK-RB','cat_drinks',18000,25000,100,12,'can',1,1767225600000,1767225600000),
  ('prd_pepsi','Pepsi','DRK-PEP','cat_drinks',7000,10000,180,24,'bottle',1,1767225600000,1767225600000),
  ('prd_coke','Coke','DRK-COK','cat_drinks',7000,10000,180,24,'bottle',1,1767225600000,1767225600000),
  ('prd_sprite','Sprite','DRK-SPR','cat_drinks',7000,10000,160,24,'bottle',1,1767225600000,1767225600000),
  ('prd_water','Water','DRK-WTR','cat_drinks',3000,6000,300,30,'bottle',1,1767225600000,1767225600000),
  ('prd_juice','Juice','DRK-JUI','cat_drinks',10000,15000,90,12,'carton',1,1767225600000,1767225600000),
  ('prd_energy','Energy Drink','DRK-ENG','cat_drinks',16000,22000,80,10,'can',1,1767225600000,1767225600000),
  ('prd_burger','Burger','FD-BUR','cat_food',22000,35000,60,10,'pcs',1,1767225600000,1767225600000),
  ('prd_fries','Fries','FD-FRI','cat_food',12000,20000,80,10,'pkt',1,1767225600000,1767225600000),
  ('prd_sandwich','Sandwich','FD-SND','cat_food',16000,25000,50,10,'pcs',1,1767225600000,1767225600000),
  ('prd_fishplate','Fish Plate','FD-FPL','cat_food',36000,55000,30,8,'plate',1,1767225600000,1767225600000),
  ('prd_nuggets','Nuggets','FD-NUG','cat_food',20000,30000,45,10,'pkt',1,1767225600000,1767225600000),
  ('prd_fish','Fish','FD-FSH','cat_food',40000,60000,25,8,'pcs',1,1767225600000,1767225600000);

INSERT OR IGNORE INTO gaming_stations(id,name,type,hourly_rate_paisa,billing_interval_min,status,active,created_at,updated_at) VALUES
  ('st_01','PC 01','Gaming PC',30000,60,'available',1,1767225600000,1767225600000),
  ('st_02','PC 02','Gaming PC',30000,60,'available',1,1767225600000,1767225600000),
  ('st_03','PS5 01','Console',50000,60,'available',1,1767225600000,1767225600000),
  ('st_04','PS5 02','Console',50000,60,'available',1,1767225600000,1767225600000);

INSERT OR IGNORE INTO settings(key,value,updated_at) VALUES
  ('cafe_name','"LEVELX CAFE"',1767225600000),
  ('currency','"PKR"',1767225600000),
  ('currency_symbol','"Rs."',1767225600000),
  ('timezone','"Asia/Karachi"',1767225600000),
  ('tax_percent','0',1767225600000),
  ('receipt_width','80',1767225600000),
  ('receipt_footer','"Thank you for visiting LEVELX CAFE"',1767225600000),
  ('default_discount_max_pct','20',1767225600000),
  ('allow_negative_stock','false',1767225600000),
  ('stock_rule','"deduct_on_bill_create"',1767225600000),
  ('gaming_billing_mode','"interval_ceil"',1767225600000);
