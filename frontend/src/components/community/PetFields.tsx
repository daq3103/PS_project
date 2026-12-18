"use client";

import { useState } from "react";
import type { CommunityPostOwnerOut, PetOptions } from "@/lib/api-client";

const input = "mt-1 w-full rounded-sm border border-line bg-paper px-3 py-2 text-sm";

export function PetFields({
  post,
  options,
  variant = "simple",
}: {
  post: CommunityPostOwnerOut | null;
  options: PetOptions;
  variant?: "simple" | "full" | "minimal";
}) {
  const [species, setSpecies] = useState(post?.pet_type ?? "dog");
  const [breed, setBreed] = useState(post?.breed ?? "");
  const details = post?.pet_details;
  const traits = [
    ["coat_length", "Độ dài lông", options.coat_lengths],
    ["pattern", "Hoa văn lông", options.patterns],
    ["sex", "Giới tính", options.sexes],
    ["size", "Vóc dáng", options.sizes],
  ] as const;

  const advancedDefaults =
    variant === "simple" &&
    !details?.colors?.length &&
    (!details?.coat_length || details.coat_length === "unknown") &&
    (!details?.pattern || details.pattern === "unknown") &&
    (!details?.sex || details.sex === "unknown") &&
    (!details?.size || details.size === "unknown") &&
    details?.age_months == null &&
    details?.weight_kg == null;

  const traitSelects = (
    <div className="grid gap-4 sm:grid-cols-2">
      {traits.map(([name, label, items]) => (
        <label key={name}>
          {label}
          <select
            aria-label={label}
            name={name}
            defaultValue={
              details?.[name] && details[name] !== "unknown"
                ? details[name]
                : name === "size"
                  ? (post?.adoption_meta.size ?? "unknown")
                  : "unknown"
            }
            className={input}
          >
            <option value="unknown">Chưa rõ</option>
            {Object.entries(items).map(([value, text]) => (
              <option key={value} value={value}>
                {text}
              </option>
            ))}
          </select>
        </label>
      ))}
      <label>
        Tuổi ước tính (tháng)
        <input
          type="number"
          min={0}
          max={480}
          name="age_months"
          defaultValue={details?.age_months ?? post?.adoption_meta.age_months ?? ""}
          className={input}
        />
      </label>
      <label>
        Cân nặng ước tính (kg)
        <input
          type="number"
          min={0.01}
          max={500}
          step="0.01"
          name="weight_kg"
          defaultValue={details?.weight_kg ?? ""}
          className={input}
        />
      </label>
    </div>
  );

  const colorCheckboxes = (
    <fieldset>
      <legend className="mb-2 text-sm">
        Màu lông <span className="text-ink-muted">(có thể chọn nhiều màu)</span>
      </legend>
      <div className="flex flex-wrap gap-2">
        {Object.entries(options.colors).map(([value, label]) => (
          <label
            key={value}
            className="flex cursor-pointer items-center gap-2 rounded-full border border-line px-3 py-2 text-sm has-checked:border-forest has-checked:bg-forest/10"
          >
            <input
              type="checkbox"
              name="colors"
              value={value}
              defaultChecked={details?.colors?.includes(value)}
              className="accent-forest"
            />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );

  if (variant === "minimal") {
    return (
      <fieldset className="space-y-4 rounded-xl border border-line p-4">
        <legend className="px-2 font-medium">Thông tin bé</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <label>
            Loài <span className="text-danger">*</span>
            <select
              aria-label="Loài"
              name="pet_type"
              value={species}
              onChange={event => {
                setSpecies(event.target.value as typeof species);
                setBreed("");
              }}
              className={input}
              required
            >
              <option value="dog">Chó</option>
              <option value="cat">Mèo</option>
              <option value="other">Khác</option>
            </select>
          </label>
          <label>
            Giống
            <input
              name="breed"
              list="pet-breed-options-minimal"
              maxLength={100}
              value={breed}
              onChange={event => setBreed(event.target.value)}
              placeholder="Ví dụ: Persian, Husky…"
              className={input}
            />
            <datalist id="pet-breed-options-minimal">
              {(options.breeds[species] ?? []).map(name => (
                <option key={name} value={name} />
              ))}
            </datalist>
          </label>
        </div>
      </fieldset>
    );
  }

  if (variant === "full") {
    return (
      <fieldset className="space-y-4 rounded-xl border border-line p-4">
        <legend className="px-2 font-medium">Đặc điểm của bé</legend>
        <p className="text-sm text-ink-muted">Điền những đặc điểm bạn biết để mọi người dễ nhận ra bé hơn.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <label>
            Loài
            <select
              aria-label="Loài"
              name="pet_type"
              value={species}
              onChange={event => {
                setSpecies(event.target.value as typeof species);
                setBreed("");
              }}
              className={input}
              required
            >
              <option value="dog">Chó</option>
              <option value="cat">Mèo</option>
              <option value="other">Khác</option>
            </select>
          </label>
          <label>
            Giống
            <input
              name="breed"
              list="pet-breed-options"
              maxLength={100}
              value={breed}
              onChange={event => setBreed(event.target.value)}
              placeholder="Chọn gợi ý hoặc nhập nếu biết"
              className={input}
            />
            <datalist id="pet-breed-options">
              {(options.breeds[species] ?? []).map(name => (
                <option key={name} value={name} />
              ))}
            </datalist>
          </label>
        </div>
        {colorCheckboxes}
        <label className="block">
          Mô tả thêm về màu lông
          <input
            name="color"
            maxLength={100}
            defaultValue={post?.color ?? ""}
            placeholder="Ví dụ: trắng ở ngực và bốn chân"
            className={input}
          />
        </label>
        {traitSelects}
        <label className="block">
          Dấu hiệu nhận dạng
          <textarea
            aria-label="Dấu hiệu nhận dạng"
            name="markings"
            rows={2}
            maxLength={500}
            defaultValue={details?.markings ?? ""}
            placeholder="Ví dụ: đuôi cụt, tai trái khuyết, đeo vòng cổ đỏ…"
            className={input}
          />
        </label>
      </fieldset>
    );
  }

  return (
    <fieldset className="space-y-4 rounded-xl border border-line p-4">
      <legend className="px-2 font-medium">Đặc điểm của bé</legend>
      <p className="text-sm text-ink-muted">Chỉ cần loài và mô tả ngắn. Các mục khác là tùy chọn.</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <label>
          Loài <span className="text-danger">*</span>
          <select
            aria-label="Loài"
            name="pet_type"
            value={species}
            onChange={event => {
              setSpecies(event.target.value as typeof species);
              setBreed("");
            }}
            className={input}
            required
          >
            <option value="dog">Chó</option>
            <option value="cat">Mèo</option>
            <option value="other">Khác</option>
          </select>
        </label>
        <label>
          Giống <span className="text-xs text-ink-muted">(không bắt buộc)</span>
          <input
            name="breed"
            list="pet-breed-options-simple"
            maxLength={100}
            value={breed}
            onChange={event => setBreed(event.target.value)}
            placeholder="Ví dụ: Husky, Anh lông ngắn…"
            className={input}
          />
          <datalist id="pet-breed-options-simple">
            {(options.breeds[species] ?? []).map(name => (
              <option key={name} value={name} />
            ))}
          </datalist>
        </label>
      </div>
      <label className="block">
        Màu lông / ngoại hình <span className="text-xs text-ink-muted">(không bắt buộc)</span>
        <input
          name="color"
          maxLength={100}
          defaultValue={post?.color ?? ""}
          placeholder="Ví dụ: lông vàng, vòng cổ đỏ, tai trắng…"
          className={input}
        />
      </label>
      <label className="block">
        Dấu hiệu nhận dạng <span className="text-xs text-ink-muted">(không bắt buộc)</span>
        <textarea
          aria-label="Dấu hiệu nhận dạng"
          name="markings"
          rows={2}
          maxLength={500}
          defaultValue={details?.markings ?? ""}
          placeholder="Đuôi cụt, sẹo, đặc điểm dễ nhận ra…"
          className={input}
        />
      </label>
      <details open={!advancedDefaults || undefined} className="rounded-lg border border-line px-3 py-2">
        <summary className="cursor-pointer py-1 text-sm font-medium text-forest">Thêm chi tiết (không bắt buộc)</summary>
        <div className="mt-3 space-y-4">
          {colorCheckboxes}
          {traitSelects}
        </div>
      </details>
    </fieldset>
  );
}