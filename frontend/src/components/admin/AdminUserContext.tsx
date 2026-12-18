"use client";
import { createContext, useContext } from "react";
import type { UserDto } from "@/lib/api-client";

export const AdminUserContext = createContext<UserDto | null>(null);

export function useAdminUser() {
  return useContext(AdminUserContext);
}
