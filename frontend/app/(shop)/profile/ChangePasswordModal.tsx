"use client";

import React from "react";
import { Eye, EyeOff, Lock, X } from "lucide-react";

interface PasswordState {
  oldPassword: string;
  newPassword: string;
  confirmPassword: string;
}

export function ChangePasswordModal({
  open,
  onClose,
  passData,
  setPassData,
  showPass,
  setShowPass,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  passData: PasswordState;
  setPassData: React.Dispatch<React.SetStateAction<PasswordState>>;
  showPass: boolean;
  setShowPass: React.Dispatch<React.SetStateAction<boolean>>;
  onSubmit: () => void;
}) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4 animate-in fade-in zoom-in duration-200">
      <div className="bg-white w-full max-w-md p-6 rounded-2xl shadow-xl relative">
        <button
          onClick={onClose}
          className="absolute top-4 right-4 text-gray-400 hover:text-red-500 transition"
        >
          <X size={20} />
        </button>

        <h3 className="text-xl font-bold text-slate-800 mb-6 flex items-center gap-2">
          <Lock className="text-green-600" size={20} /> Đổi mật khẩu
        </h3>

        <div className="space-y-4">
          {(
            [
              ["Mật khẩu hiện tại", "oldPassword"],
              ["Mật khẩu mới", "newPassword"],
              ["Xác nhận mật khẩu mới", "confirmPassword"],
            ] as const
          ).map(([label, field]) => (
            <div key={field}>
              <label className="block text-sm font-medium mb-1">{label}</label>
              <div className="relative">
                <input
                  type={showPass ? "text" : "password"}
                  className="w-full border border-gray-300 rounded-lg px-4 py-2.5 pr-10 focus:ring-2 focus:ring-green-500 outline-none"
                  value={passData[field]}
                  onChange={(e) =>
                    setPassData({ ...passData, [field]: e.target.value })
                  }
                />
                <button
                  type="button"
                  onClick={() => setShowPass(!showPass)}
                  className="absolute right-3 top-3 text-gray-400 hover:text-gray-600"
                >
                  {showPass ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>
          ))}

          <button
            onClick={onSubmit}
            className="w-full bg-green-600 text-white py-3 rounded-xl font-bold hover:bg-green-700 transition mt-4 shadow-lg hover:shadow-green-200"
          >
            Xác nhận đổi
          </button>
        </div>
      </div>
    </div>
  );
}
