"use client";

// Đăng nhập / đăng ký nhanh. Dùng ở /dang-nhap, cổng đặt hàng (/thanh-toan) và /tai-khoan.
import { useState, type ReactNode } from "react";
import { Button, Icon, Input, Panel } from "@/components/ds";
import { useAccount, type Customer } from "@/lib/account";
import { isEmail, isPhone } from "@/lib/checkout";
import { zaloLink } from "@/lib/site";

export const PASSWORD_MIN = 8;

type Mode = "login" | "register";

function Tabs({ mode, onChange }: { mode: Mode; onChange: (m: Mode) => void }) {
  return (
    <div role="group" aria-label="Đăng nhập hoặc tạo tài khoản" className="hd-seg" style={{ alignSelf: "stretch" }}>
      <button type="button" aria-pressed={mode === "login"} onClick={() => onChange("login")}>
        <Icon name="log-in" size={16} /> Đăng nhập
      </button>
      <button type="button" aria-pressed={mode === "register"} onClick={() => onChange("register")}>
        <Icon name="user" size={16} /> Tạo tài khoản
      </button>
    </div>
  );
}

function PasswordInput({ label, value, onChange, error, autoComplete, hint }: { label: string; value: string; onChange: (v: string) => void; error?: string; autoComplete: string; hint?: string }) {
  const [show, setShow] = useState(false);
  return (
    <div style={{ position: "relative" }}>
      <Input label={label} required type={show ? "text" : "password"} autoComplete={autoComplete} value={value} onChange={(e) => onChange(e.target.value)} error={error} hint={hint} style={{ paddingRight: 52 }} />
      <button
        type="button"
        onClick={() => setShow((s) => !s)}
        aria-label={show ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
        aria-pressed={show}
        style={{ position: "absolute", right: 4, top: 27, width: 44, height: 42, border: 0, background: "transparent", color: "var(--text-muted)", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}
      >
        <Icon name={show ? "eye-off" : "eye"} size={18} />
      </button>
    </div>
  );
}

/**
 * @param intro  dòng giới thiệu trên form (vd. "Đăng nhập để đặt hàng")
 * @param onDone gọi sau khi đăng nhập / đăng ký thành công
 */
export default function AuthForm({ intro, onDone, initialMode = "login" }: { intro?: ReactNode; onDone?: (u: Customer) => void; initialMode?: Mode }) {
  const { login, register } = useAccount();
  const [mode, setMode] = useState<Mode>(initialMode);
  const [loginId, setLoginId] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [trap, setTrap] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);

  const switchMode = (m: Mode) => {
    setMode(m);
    setErrors({});
    setFailure(undefined);
    // Chuyển qua lại vẫn giữ SĐT đã gõ cho đỡ phải nhập lại.
    if (m === "register" && isPhone(loginId) && !phone) setPhone(loginId);
    if (m === "login" && phone && !loginId) setLoginId(phone);
  };

  const validate = () => {
    const e: Record<string, string> = {};
    if (mode === "login") {
      if (!isPhone(loginId) && !isEmail(loginId)) e.login = "Bạn nhập số điện thoại hoặc email đã đăng ký.";
      if (!password) e.password = "Bạn nhập mật khẩu.";
    } else {
      if (name.trim().length < 2) e.name = "Bạn cho Hydron xin họ tên.";
      if (!isPhone(phone)) e.phone = "Số điện thoại chưa đúng, ví dụ 0912 345 678.";
      if (email && !isEmail(email)) e.email = "Email chưa đúng định dạng.";
      if (password.length < PASSWORD_MIN) e.password = `Mật khẩu cần ít nhất ${PASSWORD_MIN} ký tự.`;
    }
    return e;
  };

  const submit = async () => {
    setFailure(undefined);
    const e = validate();
    setErrors(e);
    if (Object.keys(e).length) {
      requestAnimationFrame(() => document.querySelector<HTMLElement>(".hd-auth [aria-invalid='true']")?.focus());
      return;
    }
    setBusy(true);
    const r = mode === "login" ? await login(loginId, password) : await register({ name, phone, email: email || undefined, password, hd_trap_k9: trap });
    setBusy(false);
    if (r.ok) {
      setPassword("");
      onDone?.(r.data.user);
      return;
    }
    if (r.errors) setErrors(r.errors);
    else setFailure(r.error ?? "Chưa kết nối được. Bạn thử lại sau ít phút nhé.");
  };

  return (
    <Panel style={{ padding: "24px clamp(18px, 4vw, 28px)", width: "100%", maxWidth: 460, display: "flex", flexDirection: "column", gap: 18 }}>
      {intro && <div style={{ fontSize: 15, lineHeight: 1.6, color: "var(--text-body)" }}>{intro}</div>}
      <Tabs mode={mode} onChange={switchMode} />
      <form
        className="hd-auth"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        style={{ display: "flex", flexDirection: "column", gap: 14 }}
      >
        {mode === "login" ? (
          <>
            <Input label="Số điện thoại hoặc email" required autoComplete="username" inputMode="email" value={loginId} onChange={(e) => setLoginId(e.target.value)} error={errors.login} placeholder="0912 345 678" />
            <PasswordInput label="Mật khẩu" autoComplete="current-password" value={password} onChange={setPassword} error={errors.password} />
          </>
        ) : (
          <>
            <Input label="Họ và tên" required autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} error={errors.name} />
            <Input label="Số điện thoại" required type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} error={errors.phone} hint="Dùng để đăng nhập và nhận tin xác nhận đơn qua Zalo." />
            <Input label="Email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} error={errors.email} hint="Không bắt buộc. Đăng nhập được bằng email này." />
            <PasswordInput label="Mật khẩu" autoComplete="new-password" value={password} onChange={setPassword} error={errors.password} hint={`Ít nhất ${PASSWORD_MIN} ký tự.`} />
            {/* Bẫy bot: tên ô cố ý vô nghĩa để trình duyệt không tự điền */}
            <input type="text" tabIndex={-1} autoComplete="off" aria-hidden value={trap} onChange={(e) => setTrap(e.target.value)} name="hd_trap_k9" data-lpignore="true" data-1p-ignore="true" data-bwignore="true" data-form-type="other" style={{ position: "absolute", left: -9999, width: 1, height: 1, opacity: 0 }} />
          </>
        )}
        {failure && (
          <div role="alert" style={{ display: "flex", gap: 8, fontSize: 13.5, lineHeight: 1.5, color: "var(--danger)" }}>
            <Icon name="triangle-alert" size={18} />
            {failure}
          </div>
        )}
        <Button type="submit" size="lg" fullWidth disabled={busy} iconRight={busy ? undefined : "arrow-right"}>
          {busy ? "Đang xử lý…" : mode === "login" ? "Đăng nhập" : "Tạo tài khoản"}
        </Button>
      </form>
      <span style={{ fontSize: 13, lineHeight: 1.55, color: "var(--text-muted)" }}>
        {mode === "login" ? (
          <>
            Quên mật khẩu? <a href={zaloLink()}>Nhắn Zalo</a> để Hydron hỗ trợ đặt lại. Chưa có tài khoản?{" "}
            <button type="button" className="hd-linklike" onClick={() => switchMode("register")}>Tạo trong 30 giây</button>
          </>
        ) : (
          <>Tài khoản giúp bạn lưu bản thiết kế, theo dõi đơn từ lúc duyệt thiết kế tới khi giao, và mua lại nhanh.</>
        )}
      </span>
    </Panel>
  );
}
