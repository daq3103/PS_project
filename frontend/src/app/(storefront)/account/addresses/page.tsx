"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useCallback, useEffect, useId, useState } from "react";
import { deliveryAddressError } from "@/lib/address";
import { contactPhoneError } from "@/lib/phone";
import { notify, dismissNoticeByKey } from "@/lib/notifications";
import { api, type AddressOut } from "@/lib/api-client";

export default function AccountAddressesPage() {
  const router = useRouter();
  const [addresses, setAddresses] = useState<AddressOut[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<AddressOut | null>(null);

  const [recipientName, setRecipientName] = useState("");
  const [recipientPhone, setRecipientPhone] = useState("");
  const [addressText, setAddressText] = useState("");
  const [isDefault, setIsDefault] = useState(true);
  const [fieldErrors, setFieldErrors] = useState({name: "", phone: "", address: ""});

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const me = await api.me();
      if (!me.user) {
        router.replace("/login");
        return;
      }
      setAddresses(await api.listAddresses());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không tải được địa chỉ");
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    void load();
  }, [load]);

  async function onCreate(e: FormEvent) {
    e.preventDefault();
    const issues = {
      name: recipientName.trim() ? "" : "Vui lòng nhập tên người nhận.",
      phone: contactPhoneError(recipientPhone) || (!recipientPhone.trim().startsWith("0") ? "SĐT người nhận tại Việt Nam cần bắt đầu bằng 0." : ""),
      address: deliveryAddressError(addressText),
    };
    setFieldErrors(issues);
    const messages = Object.values(issues).filter(Boolean);
    if (messages.length) {
      notify(messages.length > 1 ? `Có ${messages.length} mục cần kiểm tra. Vui lòng sửa các ô được đánh dấu bên dưới.` : messages[0], "error", "address-validation");
      requestAnimationFrame(() => document.querySelector<HTMLInputElement>('#address-form [aria-invalid="true"]')?.focus());
      return;
    }
    dismissNoticeByKey("address-validation");
    setSaving(true);
    setError("");
    try {
      const body = {
        recipient_name: recipientName.trim(),
        recipient_phone: recipientPhone.trim(),
        full_address: addressText.trim(),
        is_default: isDefault,
      };
      if (editing) await api.updateAddress(editing.id, body);
      else await api.createAddress(body);
      setEditing(null);
      setRecipientName("");
      setRecipientPhone("");
      setAddressText("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Lưu địa chỉ thất bại");
    } finally {
      setSaving(false);
    }
  }

  function edit(address: AddressOut | null) {
    setFieldErrors({name: "", phone: "", address: ""});
    setEditing(address);
    setRecipientName(address?.recipient_name ?? "");
    setRecipientPhone(address?.recipient_phone ?? "");
    setAddressText(address ? address.full_address || [address.street_address, address.ward_name, address.district_name, address.province_name].filter(Boolean).join(", ") : "");
    setIsDefault(address?.is_default ?? true);
    setError("");
    document.getElementById("address-form")?.scrollIntoView({ block: "center", behavior: "smooth" });
  }

  async function makeDefault(id: string) {
    try {
      await api.updateAddress(id, { is_default: true });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không đặt mặc định được");
    }
  }

  async function remove(id: string) {
    try {
      await api.deleteAddress(id);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Xoá thất bại");
    }
  }

  return (
    <div>
      <div className="flex items-baseline justify-between gap-4">
        <h1 className="font-display text-3xl">Sổ địa chỉ</h1>
        <Link href="/account" className="text-sm text-moss hover:underline">
          ← Tài khoản
        </Link>
      </div>

      <form id="address-form" noValidate onSubmit={onCreate} className="mt-8 grid max-w-xl gap-3 sm:grid-cols-2">
        {editing && <p className="font-semibold sm:col-span-2">Sửa địa chỉ của {editing.recipient_name}</p>}
        <Field label="Người nhận" value={recipientName} onChange={value => { setRecipientName(value); setFieldErrors(old => ({...old, name: ""})); }} required error={fieldErrors.name} />
        <Field label="SĐT" value={recipientPhone} onChange={value => { setRecipientPhone(value); setFieldErrors(old => ({...old, phone: ""})); }} required error={fieldErrors.phone} />
        <div className="sm:col-span-2"><Field label="Địa chỉ nhận hàng" value={addressText} onChange={value => { setAddressText(value); setFieldErrors(old => ({...old, address: ""})); }} required error={fieldErrors.address} /></div>
        <p className="text-xs text-ink-muted sm:col-span-2">Nên ghi thêm số nhà, đường, phường/xã để giao hàng thuận tiện.</p>
        <label className="flex items-center gap-2 text-sm sm:col-span-2">
          <input
            type="checkbox"
            checked={isDefault}
            onChange={(e) => setIsDefault(e.target.checked)}
          />
          Đặt làm mặc định
        </label>
        <div className="sm:col-span-2">
          <button
            type="submit"
            disabled={saving}
            className="rounded-full bg-forest px-5 py-2 text-sm font-medium text-white hover:bg-forest-deep disabled:opacity-60"
          >
            {saving ? "Đang lưu…" : editing ? "Lưu thay đổi" : "Thêm địa chỉ"}
          </button>
          {editing && <button type="button" disabled={saving} onClick={() => edit(null)} className="ml-4 text-sm underline">Hủy sửa</button>}
        </div>
      </form>

      {error && <p role="alert" className="mt-4 text-sm text-danger">{error}</p>}
      {loading && <p className="mt-6 text-ink-muted">Đang tải…</p>}

      {!loading && !error && addresses.length === 0 && <p role="status" className="mt-6 rounded-xl border border-line p-5 text-ink-muted">Bạn chưa lưu địa chỉ nào. Điền thông tin ở trên để thêm địa chỉ nhận hàng.</p>}
      <ul className="mt-10 divide-y divide-line border-y border-line text-sm">
        {addresses.map((a) => (
          <li key={a.id} className="flex flex-wrap items-start justify-between gap-3 py-4">
            <div>
              <p className="font-medium">
                {a.recipient_name} · {a.recipient_phone}
                {a.is_default ? (
                  <span className="ml-2 text-xs font-normal text-forest">(mặc định)</span>
                ) : null}
              </p>
              <p className="text-ink-muted">
                {a.full_address || [a.street_address, a.ward_name, a.district_name, a.province_name].filter(Boolean).join(", ")}
              </p>
            </div>
            <div className="flex gap-2">
              <button type="button" disabled={saving} onClick={() => edit(a)} className="rounded-lg px-3 py-2 text-forest transition hover:bg-forest/10">Sửa</button>
              {!a.is_default && (
                <button
                  type="button"
                  className="rounded-lg px-3 py-2 text-forest transition hover:bg-forest/10"
                  onClick={() => void makeDefault(a.id)}
                >
                  Đặt mặc định
                </button>
              )}
              <button
                type="button"
                className="rounded-lg px-3 py-2 text-danger transition hover:bg-danger/10"
                onClick={() => void remove(a.id)}
              >
                Xoá
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  required,
  error,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  required?: boolean;
  error?: string;
}) {
  const errorId = useId();
  return (
    <label className="block text-sm">
      <span className="text-ink-muted">{label}</span>
      <input
        value={value}
        required={required}
        aria-label={label}
        aria-invalid={!!error}
        aria-describedby={error ? errorId : undefined}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 w-full rounded-sm border border-line bg-surface px-3 py-2 outline-none focus:border-forest"
      />
      {error && <span id={errorId} role="alert" className="mt-1 block text-danger">{error}</span>}
    </label>
  );
}
