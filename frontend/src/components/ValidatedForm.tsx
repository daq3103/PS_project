"use client";

import { useState, type ComponentProps } from "react";
import { notify, dismissNoticeByKey } from "@/lib/notifications";

function errorsIn(form: HTMLFormElement) {
  return Array.from(form.elements).flatMap(element => {
    if (!(element instanceof HTMLInputElement || element instanceof HTMLSelectElement || element instanceof HTMLTextAreaElement) || element.matches(":disabled") || !element.willValidate) return [];
    const label = element.labels?.[0];
    const directText = label ? Array.from(label.childNodes).filter(n => n.nodeType === Node.TEXT_NODE).map(n => n.textContent).join(" ").trim() : "";
    const text = directText || label?.querySelector("span")?.textContent || "";
    const name = element.getAttribute("aria-label") || text?.trim() || element.name || "Thông tin";
    const validity = element.validity;
    if (validity.valueMissing || (element.required && element.type !== "checkbox" && !element.value.trim())) return [`${name}: Vui lòng ${element.type === "checkbox" ? "đánh dấu xác nhận" : "nhập hoặc chọn thông tin"}.`];
    if (validity.typeMismatch) return [`${name}: ${element.type === "email" ? "Email không đúng định dạng" : "Thông tin không đúng định dạng"}.`];
    if (validity.patternMismatch) return [`${name}: ${element.title || "Thông tin không đúng định dạng"}.`];
    if ("minLength" in element && element.minLength > 0 && element.value.length && element.value.length < element.minLength) return [`${name}: Cần ít nhất ${element.minLength} ký tự.`];
    if (validity.badInput) return [`${name}: Chỉ nhập chữ số (không dùng chữ cái hoặc ký tự lạ).`];
    if (validity.rangeUnderflow) return [`${name}: Giá trị phải từ ${(element as HTMLInputElement).min} trở lên.`];
    if (validity.rangeOverflow) return [`${name}: Giá trị không được lớn hơn ${(element as HTMLInputElement).max}.`];
    if (validity.stepMismatch) return [`${name}: ${(element as HTMLInputElement).step === "1" ? "Phải nhập số nguyên, không dùng dấu phẩy hay dấu chấm." : "Giá trị không hợp lệ."}`];
    return [];
  });
}

/** Show all invalid fields in Vietnamese, and remove each error when corrected. */
export function ValidatedForm({ onSubmit, onInput, children, ...props }: ComponentProps<"form">) {
  const [errors, setErrors] = useState<string[]>([]);
  return <form {...props} noValidate onInput={event => { if (errors.length) setErrors(errorsIn(event.currentTarget)); onInput?.(event); }} onSubmit={event => {
    const next = errorsIn(event.currentTarget);
    setErrors(next);
    if (next.length) {
      event.preventDefault();
      notify(next.length === 1 ? next[0] : `Có ${next.length} mục cần kiểm tra. Vui lòng xem các lỗi được đánh dấu trong biểu mẫu.`, "error", "form-validation");
      const form = event.currentTarget;
      requestAnimationFrame(() => form.querySelector('[role="alert"]')?.scrollIntoView({block:"nearest"}));
      return;
    }
    dismissNoticeByKey("form-validation");
    onSubmit?.(event);
  }}>
    {errors.length > 0 && <ul role="alert" className="col-span-full space-y-1 rounded-xl bg-danger/5 p-3 text-sm text-danger">{errors.map(message => <li key={message}>{message}</li>)}</ul>}
    {children}
  </form>;
}
