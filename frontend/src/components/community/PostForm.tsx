"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, type CommunityPostCreateIn, type CommunityPostOwnerOut, type PetDetails, type PetOptions, type UserDto } from "@/lib/api-client";
import { Turnstile } from "./Turnstile";
import { canManagePlatform } from "@/lib/admin-navigation";
import { PetFields } from "./PetFields";

const input = "mt-1 w-full rounded-sm border border-line bg-paper px-3 py-2 text-sm";
type Upload = { upload_id: string; url: string };

const SPECIES_LABEL: Record<string, string> = { dog: "chó", cat: "mèo", other: "thú cưng" };

export function PostForm({
  editId,
  adoption = false,
  admin = false,
}: {
  editId?: string;
  adoption?: boolean;
  admin?: boolean;
}) {
  const router = useRouter();
  const [post, setPost] = useState<CommunityPostOwnerOut | null>(null);
  const [user, setUser] = useState<UserDto | null>(null);
  const [petOptions, setPetOptions] = useState<PetOptions | null>(null);
  const [locations, setLocations] = useState<{ id: number; name: string }[]>([]);
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [kind, setKind] = useState<"lost_pet" | "adoption">(adoption ? "adoption" : "lost_pet");
  const [siteKey, setSiteKey] = useState("");
  const [token, setToken] = useState("");
  const [resetKey, setResetKey] = useState(0);
  const [requestKey, setRequestKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const [me, catalog, config, pets] = await Promise.all([api.me(), api.communityLocations(), api.communityConfig(), api.communityPetOptions()]);
        if (!me.user) { router.replace(`/login?next=${encodeURIComponent(window.location.pathname)}`); return; }
        if (!config.enabled) throw new Error("Trạm cứu hộ đang tạm ngưng");
        if (adoption && !canManagePlatform(me.user) && !me.user.staff_permissions?.includes("rescue_manage")) throw new Error("Bạn không có quyền đăng tin nhận nuôi");
        const item = editId ? (admin ? await api.adminCommunityPost(editId) : await api.getMyCommunityPost(editId)) : null;
        if (!active) return;
        setUser(me.user);
        setPost(item);
        setPetOptions(pets);
        setKind(item?.post_type === "adoption" || adoption ? "adoption" : "lost_pet");
        setUploads(item?.images ?? []); setLocations(catalog.provinces); setSiteKey(config.turnstile_site_key);
        setRequestKey(crypto.randomUUID()); setLoaded(true);
      } catch (e) { if (active) setError(e instanceof Error ? e.message : "Không tải được biểu mẫu"); }
    })();
    return () => { active = false; };
  }, [editId, adoption, admin, router]);

  async function upload(files: FileList | null) {
    if (!files) return;
    if (uploads.length + files.length > 5) { setError("Tối đa 5 ảnh"); return; }
    setUploading(true); setError("");
    try {
      for (const file of Array.from(files)) {
        if (file.size > 5 * 1024 * 1024) throw new Error("Mỗi ảnh tối đa 5 MB");
        const result = await api.uploadCommunityImage(file);
        setUploads(old => [...old, result]);
      }
    } catch (e) { setError(e instanceof Error ? e.message : "Không tải được ảnh"); }
    finally { setUploading(false); }
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); if (busy || uploading) return;
    if (!uploads.length) {
      setError("Hãy thêm ít nhất một ảnh để mọi người nhận ra bé.");
      return;
    }
    setBusy(true); setError("");
    const form = new FormData(e.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "").trim();
    const nullable = (name: string) => text(name) || null;
    const unknownTrait = <K extends keyof PetDetails>(name: string) =>
      (text(name) || "unknown") as PetDetails[K];
    const petType = text("pet_type") as "dog" | "cat" | "other";
    const breed = nullable("breed");
    const description = text("description");

    let province = locations.find(p => p.id === Number(text("province_id")));
    let contactPhone = text("contact_phone");
    let title = text("title");

    if (adoption) {
      if (description.length < 10) {
        setError("Mô tả cần ít nhất 10 ký tự.");
        setBusy(false);
        return;
      }
      province =
        locations.find(p => /hà nội/i.test(p.name)) ??
        locations[0];
      contactPhone = text("contact_phone") || (user?.phone ?? "").trim();
      if (!province) {
        setError("Chưa có danh sách khu vực.");
        setBusy(false);
        return;
      }
      if (!/^\+?[0-9]{9,15}$/.test(contactPhone)) {
        setError("Vui lòng nhập số điện thoại liên hệ hợp lệ (9–15 chữ số).");
        setBusy(false);
        return;
      }
      title = `Nhận nuôi ${SPECIES_LABEL[petType] ?? "thú cưng"}${breed ? ` ${breed}` : ""}`;
    }

    const data: CommunityPostCreateIn = {
      idempotency_key: requestKey, post_type: kind as CommunityPostCreateIn["post_type"],
      title, description: description || null, pet_type: petType,
      breed, color: nullable("color"), province_id: province?.id ?? 0, province_name: province?.name ?? "",
      pet_details: {
        colors: form.getAll("colors").map(String),
        coat_length: unknownTrait<"coat_length">("coat_length"),
        pattern: unknownTrait<"pattern">("pattern"),
        sex: unknownTrait<"sex">("sex"),
        size: unknownTrait<"size">("size"),
        age_months: text("age_months") ? Number(text("age_months")) : null,
        weight_kg: text("weight_kg") ? Number(text("weight_kg")) : null,
        markings: nullable("markings"),
      },
      district_name: post?.district_name ?? null,
      ward_name: post?.ward_name ?? null,
      location_detail: post?.location_detail ?? null,
      contact_phone: contactPhone, contact_zalo: nullable("contact_zalo"), contact_facebook: null,
      last_seen_at: kind === "lost_pet" ? (post?.last_seen_at ?? post?.found_at ?? null) : null,
      found_at: null,
      image_upload_ids: uploads.map(u => u.upload_id), turnstile_token: token || undefined,
      adoption_meta: kind === "adoption" ? {
        age_months: null,
        size: "unknown",
        vaccinated: null,
        neutered: null,
        health: null,
        requirements: null,
      } : undefined,
    };
    try {
      if (post) {
        const { idempotency_key: _key, turnstile_token: _token, post_type: _type, ...values } = data;
        if (admin) await api.adminUpdateCommunityPost(post.id, { ...values, version: post.version });
        else await api.updateCommunityPost(post.id, { ...values, version: post.version });
      } else if (adoption) await api.adminCreateAdoptionPost(data);
      else await api.createCommunityPost(data);
      if (adoption || admin) { router.push("/admin/community"); router.refresh(); }
      else window.location.assign(`/account/community?${post ? "updated" : "created"}=1`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không lưu được tin"); setToken(""); setResetKey(v => v + 1);
    } finally { setBusy(false); }
  }
  if (!loaded) return <div className="p-6"><p role="status">{error || "Đang tải…"}</p><Link href="/login" className="text-forest underline">Đăng nhập</Link></div>;

  if (adoption) {
    return <form onSubmit={submit} onChange={() => setRequestKey(crypto.randomUUID())} className="mx-auto max-w-2xl space-y-5">
      <h1 className="font-display text-3xl text-forest">{post ? "Sửa tin nhận nuôi" : "Đăng tin nhận nuôi"}</h1>
      <p className="text-sm text-ink-muted">Chỉ cần loài, giống, SĐT liên hệ, mô tả và ảnh. Tiêu đề và khu vực được tạo tự động.</p>
      {error && <p role="alert" className="text-danger">{error}</p>}
      {petOptions && <PetFields post={post} options={petOptions} variant="minimal" />}
      <label className="block">
        Số điện thoại liên hệ <span className="text-danger">*</span>
        <input
          name="contact_phone"
          type="tel"
          required
          pattern="\+?[0-9]{9,15}"
          defaultValue={post?.contact_phone ?? (user?.phone ?? "").trim()}
          placeholder="09xxxxxxxx"
          className={input}
        />
      </label>
      <label className="block">Mô tả <span className="text-danger">*</span>
        <textarea name="description" required minLength={10} rows={4} maxLength={3000} defaultValue={post?.description ?? ""} className={input} />
      </label>
      <fieldset className="space-y-3 rounded-xl border border-line p-4">
        <legend className="px-2 font-medium text-forest">Ảnh <span className="text-danger">*</span> ({uploads.length}/5)</legend>
        <p className="text-sm text-ink-muted">Ít nhất một ảnh rõ mặt hoặc toàn thân.</p>
        <input type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={uploading || busy || uploads.length >= 5} onChange={e => void upload(e.target.files)} className={input} />
      </fieldset>
      <div className="flex flex-wrap gap-3">{uploads.map((u, index) => <div key={u.upload_id} className="w-28 space-y-1"><img src={u.url} alt={`Ảnh đính kèm ${index + 1}`} className="h-24 w-28 rounded-sm object-cover" />
        {index === 0 ? <span className="block text-xs text-forest">Ảnh đại diện</span> : <button type="button" disabled={busy || uploading} onClick={() => { setUploads(old => [u, ...old.filter(i => i.upload_id !== u.upload_id)]); setRequestKey(crypto.randomUUID()); }} className="block text-xs text-forest underline">Làm ảnh đại diện</button>}
        <button type="button" disabled={busy || uploading} onClick={() => { setUploads(old => old.filter(i => i.upload_id !== u.upload_id)); setRequestKey(crypto.randomUUID()); }} className="text-sm text-danger">Xóa ảnh</button></div>)}</div>
      <button disabled={busy || uploading} className="rounded-full bg-forest px-6 py-3 text-white disabled:opacity-50">{uploading ? "Đang tải ảnh…" : busy ? "Đang lưu…" : "Lưu tin"}</button>
    </form>;
  }

  return <form onSubmit={submit} onChange={() => setRequestKey(crypto.randomUUID())} className="mx-auto max-w-2xl space-y-5">
    <h1 className="font-display text-3xl text-forest">
      {post ? "Sửa tin cứu hộ" : "Đăng tin cần tìm thú cưng"}
    </h1>
    <p className="text-sm text-ink-muted">Tin sẽ hiển thị sau khi được duyệt. Sửa nội dung sẽ cần duyệt lại.</p>
    {error && <p role="alert" className="text-danger">{error}</p>}
    <label className="block">Tiêu đề<input name="title" required minLength={5} maxLength={255} defaultValue={post?.title} className={input} /></label>
    <label className="block">Mô tả<textarea name="description" rows={4} maxLength={3000} defaultValue={post?.description ?? ""} className={input} /></label>
    {petOptions && <PetFields post={post} options={petOptions} variant="simple" />}
    <fieldset className="space-y-4 rounded-xl border border-line p-4">
      <legend className="px-2 font-medium text-forest">Khu vực & liên hệ</legend>
      <p className="text-sm text-ink-muted">Chọn tỉnh/thành, số gọi được và ảnh bé.</p>
      <label className="block">
        Khu vực <span className="text-danger">*</span>
        <select name="province_id" required defaultValue={post?.province_id ?? ""} className={input}>
          <option value="">Chọn khu vực</option>
          {locations.map(p => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        Điện thoại liên hệ <span className="text-danger">*</span>
        <input
          name="contact_phone"
          type="tel"
          required
          pattern="\+?[0-9]{9,15}"
          defaultValue={post?.contact_phone}
          placeholder="09xxxxxxxx"
          className={input}
        />
      </label>
      <label className="block">
        Zalo <span className="text-xs text-ink-muted">(không bắt buộc, nếu khác số trên)</span>
        <input
          name="contact_zalo"
          type="tel"
          maxLength={20}
          defaultValue={post?.contact_zalo ?? ""}
          placeholder="Số Zalo"
          className={input}
        />
      </label>
    </fieldset>
    <fieldset className="space-y-3 rounded-xl border border-line p-4">
      <legend className="px-2 font-medium text-forest">
        Ảnh <span className="text-danger">*</span> ({uploads.length}/5)
      </legend>
      <p className="text-sm text-ink-muted">Ít nhất một ảnh rõ mặt hoặc toàn thân để người khác nhận ra bé.</p>
      <input
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple
        disabled={uploading || busy || uploads.length >= 5}
        onChange={e => void upload(e.target.files)}
        className={input}
      />
    </fieldset>
    <div className="flex flex-wrap gap-3">{uploads.map((u, index) => <div key={u.upload_id} className="w-28 space-y-1"><img src={u.url} alt={`Ảnh đính kèm ${index + 1}`} className="h-24 w-28 rounded-sm object-cover" />
      {index === 0 ? <span className="block text-xs text-forest">Ảnh đại diện</span> : <button type="button" disabled={busy || uploading} onClick={() => { setUploads(old => [u, ...old.filter(i => i.upload_id !== u.upload_id)]); setRequestKey(crypto.randomUUID()); }} className="block text-xs text-forest underline">Làm ảnh đại diện</button>}
      <button type="button" disabled={busy || uploading} onClick={() => { setUploads(old => old.filter(i => i.upload_id !== u.upload_id)); setRequestKey(crypto.randomUUID()); }} className="text-sm text-danger">Xóa ảnh</button></div>)}</div>
    {!post && <Turnstile siteKey={siteKey} onToken={setToken} resetKey={resetKey} />}
    <button disabled={busy || uploading || (!post && !!siteKey && !token)} className="rounded-full bg-forest px-6 py-3 text-white disabled:opacity-50">{uploading ? "Đang tải ảnh…" : busy ? "Đang lưu…" : "Lưu tin"}</button>
  </form>;
}
