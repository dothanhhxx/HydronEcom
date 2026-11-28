"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import AuthForm from "@/components/account/AuthForm";
import { Badge, Button, Icon, Input, Panel, Skeleton, formatVND } from "@/components/ds";
import { ProductGridList } from "@/components/catalog/ProductCard";
import { useAccount, type Customer } from "@/lib/account";
import { postJSON } from "@/lib/api";
import { useCart } from "@/lib/cart";
import { ORDER_STEPS, formatDateTime, isPhone, normalizePhone, statusText, type Order } from "@/lib/checkout";
import { localOrder, localOrders, removeAddress, savedAddresses, type SavedAddress } from "@/lib/orders-store";
import { zaloLink } from "@/lib/site";
import OrderView from "./OrderView";

const Loading = () => (
  <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
    <Skeleton h={32} w="50%" />
    <Skeleton h={120} />
    <Skeleton h={200} />
  </div>
);

/** /dat-hang-thanh-cong?ma=… */
export function OrderSuccess() {
  const code = useSearchParams().get("ma") ?? "";
  const [order, setOrder] = useState<Order | null | undefined>(undefined);
  useEffect(() => {
    const local = localOrder(code);
    if (local) return setOrder(local);
    let alive = true;
    fetchJSON<{ order: Order }>(`/api/me/orders/${encodeURIComponent(code)}`).then((d) => alive && setOrder(d?.order ?? null));
    return () => {
      alive = false;
    };
  }, [code]);
  return (
    <div className="lt-container" style={{ paddingTop: "32px", paddingBottom: "80px", maxWidth: 900 }}>
      {order === undefined ? (
        <Loading />
      ) : order ? (
        <OrderView order={order} fresh />
      ) : (
        <Panel style={{ padding: 28, display: "flex", flexDirection: "column", gap: 14, alignItems: "flex-start" }}>
          <p style={{ margin: 0, fontSize: 15, lineHeight: 1.6 }}>Không tìm thấy đơn {code} trên thiết bị này. Bạn tra cứu bằng mã đơn và số điện thoại nhé.</p>
          <Button href="/tra-cuu-don">Tra cứu đơn hàng</Button>
        </Panel>
      )}
    </div>
  );
}

/** Thanh 4 nấc gọn cho từng dòng đơn; chữ trạng thái nằm ở Badge, thanh này chỉ minh họa. */
function MiniTrack({ status }: { status: number }) {
  return (
    <span aria-hidden style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 4, width: "100%", maxWidth: 240 }}>
      {ORDER_STEPS.map((s, i) => (
        <span key={s} style={{ height: 4, borderRadius: 2, background: status >= i ? "var(--primary)" : "var(--border-strong)" }} />
      ))}
    </span>
  );
}

function OrderRow({ order, onOpen, rowRef }: { order: Order; onOpen: () => void; rowRef: (el: HTMLButtonElement | null) => void }) {
  const st = statusText(order);
  const qty = order.items.reduce((n, i) => n + i.qty, 0);
  return (
    <li style={{ borderBottom: "1px solid var(--border-hairline)" }}>
      <button ref={rowRef} type="button" onClick={onOpen} className="hd-order-row" aria-label={`Xem đơn ${order.code}, ${st.label}`}>
        <span style={{ display: "flex", flexDirection: "column", gap: 8, minWidth: 0, flex: "1 1 auto" }}>
          <span style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
            <strong style={{ fontSize: 16, fontWeight: 700, letterSpacing: ".04em", color: "var(--text-strong)" }}>{order.code}</strong>
            <Badge tone={st.tone}>{st.label}</Badge>
          </span>
          <span style={{ fontSize: 14, lineHeight: 1.5, color: "var(--text-body)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {qty} sản phẩm: {order.items.map((i) => i.name).join(", ")}
          </span>
          <span style={{ fontSize: 13, color: "var(--text-muted)" }}>Đặt lúc {formatDateTime(order.createdAt)}</span>
          {order.status >= 0 && <MiniTrack status={order.status} />}
        </span>
        <span style={{ display: "flex", alignItems: "center", gap: 6, flex: "none", fontSize: 15, fontWeight: 500, color: "var(--text-strong)" }}>
          {formatVND(order.totals.total)}
          <Icon name="chevron-right" size={18} color="var(--text-muted)" />
        </span>
      </button>
    </li>
  );
}

const fetchJSON = async <T,>(url: string): Promise<T | undefined> => {
  try {
    const r = await fetch(url);
    return r.ok ? ((await r.json()) as T) : undefined;
  } catch {
    return undefined; // mất mạng: nơi gọi tự thử dữ liệu trên máy
  }
};

/** /tra-cuu-don: không cần đăng nhập. Tra bằng SĐT (xem danh sách đơn) hoặc mã đơn + SĐT (xem đủ chi tiết). */
export function OrderLookup() {
  const params = useSearchParams();
  const [mode, setMode] = useState<"phone" | "code">(params.get("ma") ? "code" : "phone");
  const [code, setCode] = useState(params.get("ma") ?? "");
  const [phone, setPhone] = useState("");
  const [order, setOrder] = useState<Order>();
  const [list, setList] = useState<{ phone: string; orders: Order[] }>();
  const [openIdx, setOpenIdx] = useState<number>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const rows = useRef<(HTMLButtonElement | null)[]>([]);
  const backRef = useRef<HTMLDivElement>(null);
  const lastOpened = useRef<number | undefined>(undefined);

  // Mở đơn: đưa focus tới nút quay lại; quay lại: trả focus về đúng dòng vừa mở.
  useEffect(() => {
    if (openIdx !== undefined) backRef.current?.querySelector("button")?.focus();
    else if (lastOpened.current !== undefined) rows.current[lastOpened.current]?.focus();
  }, [openIdx]);

  const switchMode = (m: "phone" | "code") => {
    setMode(m);
    setError(undefined);
  };

  const findByPhone = async () => {
    if (!isPhone(phone)) return setError("Số điện thoại chưa đúng, ví dụ 0912 345 678.");
    setError(undefined);
    setBusy(true);
    const p = normalizePhone(phone);
    const data = await fetchJSON<{ orders: Order[] }>(`/api/orders/by-phone?sdt=${encodeURIComponent(p)}`);
    const orders = data?.orders ?? localOrders(p);
    setBusy(false);
    setOpenIdx(undefined);
    lastOpened.current = undefined;
    setList({ phone: p, orders });
    if (!data && orders.length === 0) setError("Chưa tải được danh sách đơn. Bạn kiểm tra kết nối rồi thử lại, hoặc nhắn Zalo để Hydron tra giúp.");
  };

  const findByCode = async () => {
    const c = code.trim().toUpperCase();
    if (!c) return setError("Bạn nhập mã đơn, ví dụ HDAB12CD.");
    if (!isPhone(phone)) return setError("Số điện thoại chưa đúng, ví dụ 0912 345 678.");
    setError(undefined);
    setBusy(true);
    const p = normalizePhone(phone);
    let found = (await fetchJSON<{ order: Order }>(`/api/orders?ma=${encodeURIComponent(c)}&sdt=${encodeURIComponent(p)}`))?.order;
    if (!found) {
      const local = localOrder(c);
      if (local && (local.buyer.phone === p || local.recipient?.phone === p)) found = local;
    }
    setBusy(false);
    setOrder(found);
    if (!found) setError("Không tìm thấy đơn với mã và số điện thoại này. Bạn kiểm tra lại, hoặc nhắn Zalo để Hydron tra giúp.");
  };

  const phoneInput = (
    <Input label="Số điện thoại đặt hàng" type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="0912 345 678" />
  );
  const opened = list && openIdx !== undefined ? list.orders[openIdx] : undefined;
  const active = list?.orders.filter((o) => o.status === 1 || o.status === 2).length ?? 0;

  return (
    <div className="lt-container" style={{ paddingTop: "8px", paddingBottom: "80px", maxWidth: 900, display: "flex", flexDirection: "column", gap: 28 }}>
      <div role="group" aria-label="Cách tra cứu" className="hd-seg">
        <button type="button" aria-pressed={mode === "phone"} onClick={() => switchMode("phone")}>
          <Icon name="phone" size={16} /> Bằng số điện thoại
        </button>
        <button type="button" aria-pressed={mode === "code"} onClick={() => switchMode("code")}>
          <Icon name="receipt" size={16} /> Bằng mã đơn
        </button>
      </div>

      <form
        onSubmit={(e) => { e.preventDefault(); if (mode === "phone") findByPhone(); else findByCode(); }}
        style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "flex-start" }}
      >
        {mode === "code" && (
          <div style={{ flex: "1 1 200px" }}>
            <Input label="Mã đơn" value={code} onChange={(e) => setCode(e.target.value)} placeholder="HDAB12CD" style={{ textTransform: "uppercase" }} />
          </div>
        )}
        <div style={{ flex: "1 1 220px" }}>{phoneInput}</div>
        <Button type="submit" disabled={busy} iconLeft="search" style={{ marginTop: 25, height: 48 }}>
          {busy ? "Đang tìm…" : mode === "phone" ? "Xem đơn của số này" : "Tra cứu"}
        </Button>
      </form>

      {error && (
        <div role="alert" style={{ display: "flex", gap: 8, fontSize: 14, color: "var(--danger)" }}>
          <Icon name="info" size={18} />
          <span>{error} <a href={zaloLink()}>Nhắn Zalo</a></span>
        </div>
      )}

      {mode === "code" && order && <OrderView key={order.code} order={order} />}

      {mode === "phone" && list && (
        opened ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            <div ref={backRef} style={{ alignSelf: "flex-start" }}>
              <Button variant="ghost" size="sm" iconLeft="arrow-left" onClick={() => setOpenIdx(undefined)}>
                Tất cả đơn của số {list.phone}
              </Button>
            </div>
            <OrderView key={`${openIdx}-${opened.code}`} order={opened} />
          </div>
        ) : list.orders.length === 0 ? (
          !error && (
            <Panel style={{ padding: 24, display: "flex", flexDirection: "column", gap: 14, alignItems: "flex-start" }}>
              <p role="status" style={{ margin: 0, fontSize: 15, lineHeight: 1.6 }}>
                Chưa có đơn nào đặt bằng số {list.phone}. Nếu bạn đặt bằng số khác hoặc nhờ người khác đặt giúp, thử lại với số đó.
              </p>
              <Button variant="secondary" href={zaloLink()} iconLeft="message-circle">Nhắn Zalo để Hydron tra giúp</Button>
            </Panel>
          )
        ) : (
          <section aria-labelledby="order-list-title" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <h2 id="order-list-title" style={{ margin: 0, fontSize: 18, fontWeight: 500, color: "var(--text-strong)" }}>
              {list.orders.length} đơn đặt bằng số {list.phone}
            </h2>
            <p role="status" style={{ margin: 0, fontSize: 14, color: "var(--text-muted)" }}>
              {active > 0 ? `${active} đơn đang được xử lý hoặc giao. ` : ""}Chọn một đơn để xem đang ở bước nào.
            </p>
            <ul style={{ listStyle: "none", margin: "8px 0 0", padding: 0, borderTop: "1px solid var(--border-hairline)" }}>
              {list.orders.map((o, i) => (
                <OrderRow
                  key={`${i}-${o.code}`}
                  order={o}
                  rowRef={(el) => { rows.current[i] = el; }}
                  onOpen={() => { lastOpened.current = i; setOpenIdx(i); }}
                />
              ))}
            </ul>
          </section>
        )
      )}
    </div>
  );
}

type AccountFilter = "all" | "active" | "done" | "cancelled";
const FILTERS: { id: AccountFilter; label: string; match: (o: Order) => boolean }[] = [
  { id: "all", label: "Tất cả", match: () => true },
  { id: "active", label: "Đang xử lý", match: (o) => o.status >= 0 && o.status < 3 },
  { id: "done", label: "Đã giao", match: (o) => o.status === 3 },
  { id: "cancelled", label: "Đã hủy", match: (o) => o.status < 0 },
];

/** Một dòng đơn trong "Theo dõi đơn hàng": bấm để mở trang chi tiết đơn. */
function AccountOrderRow({ order }: { order: Order }) {
  const st = statusText(order);
  const qty = order.items.reduce((n, i) => n + i.qty, 0);
  const designs = order.items.filter((i) => i.custom).length;
  return (
    <li style={{ borderBottom: "1px solid var(--border-hairline)" }}>
      <Link href={`/tai-khoan/don-hang/${order.code}`} className="hd-order-row" aria-label={`Xem đơn ${order.code}, ${st.label}`} style={{ textDecoration: "none" }}>
        <span style={{ display: "flex", flexDirection: "column", gap: 8, minWidth: 0, flex: "1 1 auto" }}>
          <span style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
            <strong style={{ fontSize: 16, fontWeight: 700, letterSpacing: ".04em", color: "var(--text-strong)" }}>{order.code}</strong>
            <Badge tone={st.tone}>{st.label}</Badge>
            {designs > 0 && (
              <span style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12.5, color: "var(--primary)" }}>
                <Icon name="pencil" size={13} />
                {designs} bình in riêng
              </span>
            )}
          </span>
          <span style={{ fontSize: 14, lineHeight: 1.5, color: "var(--text-body)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {qty} sản phẩm: {order.items.map((i) => i.name).join(", ")}
          </span>
          <span style={{ fontSize: 13, color: "var(--text-muted)" }}>Đặt lúc {formatDateTime(order.createdAt)}</span>
          {order.status >= 0 && <MiniTrack status={order.status} />}
        </span>
        <span style={{ display: "flex", alignItems: "center", gap: 6, flex: "none", fontSize: 15, fontWeight: 500, color: "var(--text-strong)" }}>
          {formatVND(order.totals.total)}
          <Icon name="chevron-right" size={18} color="var(--text-muted)" />
        </span>
      </Link>
    </li>
  );
}

function ProfileCard() {
  const { user, logout, setUser } = useAccount();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  if (!user) return null;

  const save = async () => {
    setBusy(true);
    const r = await postJSON<{ user: Customer }>("/api/auth/me", { name, email }, "PATCH");
    setBusy(false);
    if (r.ok) {
      setUser(r.data.user);
      setEditing(false);
      setErrors({});
    } else setErrors(r.errors ?? { name: r.error ?? "Chưa lưu được, bạn thử lại nhé." });
  };

  return (
    <Panel style={{ padding: 20, display: "flex", flexWrap: "wrap", alignItems: "center", gap: 16 }}>
      <span aria-hidden style={{ width: 52, height: 52, borderRadius: 26, flex: "none", display: "flex", alignItems: "center", justifyContent: "center", background: "var(--primary)", color: "var(--text-on-primary)", font: "600 20px var(--font-display)" }}>
        {user.name.trim().split(/\s+/).pop()?.[0]?.toUpperCase() ?? "H"}
      </span>
      {editing ? (
        <form onSubmit={(e) => { e.preventDefault(); save(); }} style={{ flex: "1 1 320px", display: "flex", flexWrap: "wrap", gap: 12, alignItems: "flex-start" }}>
          <div style={{ flex: "1 1 200px" }}><Input label="Họ và tên" value={name} onChange={(e) => setName(e.target.value)} error={errors.name} autoComplete="name" /></div>
          <div style={{ flex: "1 1 200px" }}><Input label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} error={errors.email} autoComplete="email" /></div>
          <div style={{ display: "flex", gap: 8, marginTop: 25 }}>
            <Button type="submit" disabled={busy}>{busy ? "Đang lưu…" : "Lưu"}</Button>
            <Button variant="ghost" onClick={() => { setEditing(false); setErrors({}); }}>Hủy</Button>
          </div>
        </form>
      ) : (
        <>
          <div style={{ flex: "1 1 220px", minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
            <strong style={{ fontSize: 18, fontWeight: 600, color: "var(--text-strong)" }}>{user.name}</strong>
            <span style={{ fontSize: 14, color: "var(--text-muted)" }}>
              {user.phone}
              {user.email ? ` · ${user.email}` : ""}
            </span>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <Button variant="ghost" size="sm" iconLeft="pencil" onClick={() => { setName(user.name); setEmail(user.email ?? ""); setEditing(true); }}>Sửa</Button>
            <Button variant="secondary" size="sm" iconLeft="log-out" onClick={() => logout()}>Đăng xuất</Button>
          </div>
        </>
      )}
    </Panel>
  );
}

/** /tai-khoan: hồ sơ + theo dõi đơn hàng (lấy từ server theo tài khoản), sổ địa chỉ, yêu thích. */
export function AccountPage() {
  const { user, ready } = useAccount();
  const { wishlist } = useCart();
  const [orders, setOrders] = useState<Order[]>();
  const [loadError, setLoadError] = useState(false);
  const [filter, setFilter] = useState<AccountFilter>("all");
  const [book, setBook] = useState<SavedAddress[]>([]);

  useEffect(() => setBook(savedAddresses()), []);

  useEffect(() => {
    if (!user) return setOrders(undefined);
    let alive = true;
    setLoadError(false);
    fetchJSON<{ orders: Order[] }>("/api/me/orders").then((d) => {
      if (!alive) return;
      setOrders(d?.orders ?? []);
      setLoadError(!d);
    });
    return () => {
      alive = false;
    };
  }, [user]);

  const h2 = { margin: "0 0 16px", fontSize: 20, fontWeight: 500, color: "var(--text-strong)" } as const;

  if (!ready)
    return (
      <div className="lt-container" style={{ paddingTop: 8, paddingBottom: 80 }}>
        <Loading />
      </div>
    );

  if (!user)
    return (
      <div className="lt-container" style={{ paddingTop: 8, paddingBottom: 80, display: "flex", flexDirection: "column", alignItems: "center", gap: 16 }}>
        <AuthForm intro={<>Đăng nhập để theo dõi đơn hàng và xem lại các bản thiết kế bình bạn đã đặt.</>} />
        <p style={{ margin: 0, maxWidth: 460, fontSize: 13.5, lineHeight: 1.6, color: "var(--text-muted)" }}>
          Đơn đặt trước khi có tài khoản: bạn <Link href="/tra-cuu-don">tra cứu bằng số điện thoại</Link>.
        </p>
      </div>
    );

  const list = (orders ?? []).filter(FILTERS.find((f) => f.id === filter)!.match);
  const active = (orders ?? []).filter(FILTERS[1].match).length;

  return (
    <div className="lt-container" style={{ paddingTop: "8px", paddingBottom: "80px", display: "flex", flexDirection: "column", gap: 40 }}>
      <ProfileCard />

      <section aria-labelledby="theo-doi-don">
        <h2 id="theo-doi-don" style={h2}>Theo dõi đơn hàng</h2>
        {orders === undefined ? (
          <Loading />
        ) : loadError ? (
          <div role="alert" style={{ display: "flex", gap: 8, fontSize: 14, color: "var(--danger)" }}>
            <Icon name="info" size={18} />
            <span>Chưa tải được đơn hàng. Bạn kiểm tra kết nối rồi tải lại trang, hoặc <a href={zaloLink()}>nhắn Zalo</a>.</span>
          </div>
        ) : orders.length === 0 ? (
          <Panel style={{ padding: 24, display: "flex", flexDirection: "column", gap: 14, alignItems: "flex-start" }}>
            <p style={{ margin: 0, fontSize: 15, lineHeight: 1.6 }}>Bạn chưa có đơn nào trong tài khoản này.</p>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
              <Button href="/thiet-ke-3d" iconLeft="pencil">Thiết kế bình của bạn</Button>
              <Button variant="secondary" href="/san-pham">Xem các mẫu bình</Button>
            </div>
          </Panel>
        ) : (
          <>
            <div role="group" aria-label="Lọc đơn hàng" className="hd-seg" style={{ marginBottom: 8, flexWrap: "wrap" }}>
              {FILTERS.map((f) => (
                <button key={f.id} type="button" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
                  {f.label} ({orders.filter(f.match).length})
                </button>
              ))}
            </div>
            <p role="status" style={{ margin: "0 0 4px", fontSize: 14, color: "var(--text-muted)" }}>
              {active > 0 ? `${active} đơn đang được xử lý. ` : ""}Chọn một đơn để xem đang ở bước nào và chi tiết bản thiết kế.
            </p>
            {list.length === 0 ? (
              <p style={{ margin: "12px 0 0", fontSize: 15, color: "var(--text-body)" }}>Không có đơn nào ở mục này.</p>
            ) : (
              <ul style={{ listStyle: "none", margin: "8px 0 0", padding: 0, borderTop: "1px solid var(--border-hairline)" }}>
                {list.map((o) => (
                  <AccountOrderRow key={o.code} order={o} />
                ))}
              </ul>
            )}
          </>
        )}
        <p style={{ margin: "16px 0 0", fontSize: 13.5, color: "var(--text-muted)" }}>
          Đơn đặt trước khi có tài khoản: <Link href="/tra-cuu-don">tra cứu bằng số điện thoại</Link>.
        </p>
      </section>

      <section>
        <h2 style={h2}>Sổ địa chỉ</h2>
        {book.length === 0 ? (
          <p style={{ margin: 0, fontSize: 15, color: "var(--text-body)" }}>Địa chỉ bạn dùng khi đặt hàng sẽ được lưu ở đây (trên thiết bị này) để lần sau điền nhanh.</p>
        ) : (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))", gap: 12 }}>
            {book.map((a, i) => (
              <Panel key={i} style={{ padding: 16, fontSize: 14, lineHeight: 1.55, display: "flex", justifyContent: "space-between", gap: 8 }}>
                <span>
                  <strong style={{ fontWeight: 500 }}>{a.name}</strong> · {a.phone}
                  <br />
                  {a.address}, {a.province}
                </span>
                <button type="button" aria-label="Xóa địa chỉ" onClick={() => { removeAddress(i); setBook(savedAddresses()); }} style={{ border: 0, background: "transparent", color: "var(--text-muted)", cursor: "pointer", alignSelf: "flex-start", padding: 4 }}>
                  <Icon name="trash-2" size={16} />
                </button>
              </Panel>
            ))}
          </div>
        )}
      </section>

      <section>
        <h2 style={h2}>Sản phẩm yêu thích ({wishlist.length})</h2>
        <Link href="/yeu-thich">Xem danh sách yêu thích</Link>
      </section>
    </div>
  );
}

/** /tai-khoan/don-hang/[ma]: chi tiết một đơn của tài khoản (trạng thái + bản thiết kế). */
export function AccountOrderDetail({ code }: { code: string }) {
  const { user, ready } = useAccount();
  const [state, setState] = useState<{ order?: Order; error?: string }>();

  useEffect(() => {
    if (!user) return;
    let alive = true;
    setState(undefined);
    fetch(`/api/me/orders/${encodeURIComponent(code)}`, { cache: "no-store" })
      .then(async (r) => {
        const d = (await r.json().catch(() => ({}))) as { order?: Order; error?: string };
        if (alive) setState(r.ok && d.order ? { order: d.order } : { error: d.error ?? "Không tìm thấy đơn này trong tài khoản của bạn." });
      })
      .catch(() => alive && setState({ error: "Mạng đang chập chờn. Bạn kiểm tra kết nối rồi tải lại trang." }));
    return () => {
      alive = false;
    };
  }, [user, code]);

  return (
    <div className="lt-container" style={{ paddingTop: 8, paddingBottom: 80, maxWidth: 900, display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ alignSelf: "flex-start" }}>
        <Button variant="ghost" size="sm" iconLeft="arrow-left" href="/tai-khoan">Tất cả đơn hàng</Button>
      </div>
      {!ready ? (
        <Loading />
      ) : !user ? (
        <div style={{ display: "flex", justifyContent: "center" }}>
          <AuthForm intro={<>Đăng nhập để xem đơn {code}.</>} />
        </div>
      ) : !state ? (
        <Loading />
      ) : state.order ? (
        <OrderView key={state.order.code} order={state.order} />
      ) : (
        <Panel style={{ padding: 24, display: "flex", flexDirection: "column", gap: 14, alignItems: "flex-start" }}>
          <p role="alert" style={{ margin: 0, fontSize: 15, lineHeight: 1.6 }}>{state.error}</p>
          <Button variant="secondary" href="/tra-cuu-don">Tra cứu bằng số điện thoại</Button>
        </Panel>
      )}
    </div>
  );
}

/** /yeu-thich */
export function WishlistPage() {
  const { wishlist, ready, products } = useCart();
  const list = products.filter((p) => wishlist.includes(p.slug));
  return (
    <div className="lt-container" style={{ paddingTop: "8px", paddingBottom: "80px" }}>
      {!ready ? (
        <Loading />
      ) : list.length === 0 ? (
        <Panel style={{ padding: "32px 28px", maxWidth: 560, display: "flex", flexDirection: "column", gap: 16, alignItems: "flex-start" }}>
          <Icon name="heart" size={28} color="var(--accent)" />
          <p style={{ margin: 0, fontSize: 15, lineHeight: 1.6 }}>Bạn chưa lưu sản phẩm nào. Bấm biểu tượng trái tim trên ảnh sản phẩm để lưu lại và quay lại sau.</p>
          <Button href="/san-pham" iconRight="arrow-right">Xem các mẫu bình</Button>
        </Panel>
      ) : (
        <ProductGridList products={list} />
      )}
    </div>
  );
}
