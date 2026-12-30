"use client";

import React, { useEffect } from "react";
import { useRouter } from "next/navigation";
import copy from "clipboard-copy";
import { toast } from "sonner";
import { Copy, Loader2, QrCode, X } from "lucide-react";
import { BANK_INFO } from "@/config/bank.config";
import { Order, orderService } from "@/services/order.service";

export function BankTransferModal({
  order,
  onClose,
  onSuccess,
}: {
  order: Pick<Order, "_id" | "totalAmount"> | null;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const router = useRouter();

  useEffect(() => {
    if (!order) return;
    const interval = setInterval(async () => {
      try {
        const res = await orderService.getOrderById(order._id);
        if (res.status === "CONFIRMED" || res.status === "PAID") {
          toast.success("Thanh toán thành công!");
          clearInterval(interval);
          onSuccess();
          router.push(`/thank-you?orderId=${order._id}`);
        }
      } catch {
        toast.error("Lỗi kiểm tra trạng thái thanh toán!");
      }
    }, 3000);
    return () => clearInterval(interval);
  }, [order, router, onSuccess]);

  if (!order) return null;

  const amount = order.totalAmount;
  const content = `THANHTOAN ${order._id.slice(-6).toUpperCase()}`;
  const qrUrl = `https://img.vietqr.io/image/${BANK_INFO.BANK_ID}-${BANK_INFO.ACCOUNT_NO}-${BANK_INFO.TEMPLATE}.png?amount=${amount}&addInfo=${content}&accountName=${encodeURIComponent(BANK_INFO.ACCOUNT_NAME)}`;

  const handleCopy = () => {
    copy(content);
    toast.success("Đã sao chép nội dung chuyển khoản");
  };

  return (
    <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 animate-in fade-in duration-200">
      <div className="bg-white rounded-2xl p-6 max-w-sm w-full shadow-2xl relative">
        <button
          onClick={onClose}
          className="absolute top-4 right-4 text-gray-400 hover:text-red-500 transition"
        >
          <X size={20} />
        </button>

        <div className="text-center mb-6">
          <h3 className="text-xl font-bold text-green-700 flex items-center justify-center gap-2">
            <QrCode /> Quét mã để thanh toán
          </h3>
          <p className="text-sm text-gray-500 mt-1">
            Hệ thống sẽ tự động duyệt sau khi nhận tiền.
          </p>
        </div>

        <div className="bg-gray-100 p-4 rounded-xl mb-6 flex justify-center">
          <img
            src={qrUrl}
            alt="QR Code"
            className="w-full h-auto rounded-lg mix-blend-multiply"
          />
        </div>

        <div className="space-y-4 text-sm">
          <div className="flex justify-between items-center bg-gray-50 p-3 rounded-lg">
            <span className="text-gray-600">Số tiền:</span>
            <span className="font-bold text-red-600 text-lg">
              {amount.toLocaleString()}đ
            </span>
          </div>
          <div className="bg-blue-50 p-3 rounded-lg border border-blue-100">
            <div className="flex justify-between items-center mb-1">
              <span className="text-gray-600">Nội dung CK:</span>
              <button
                onClick={handleCopy}
                className="text-blue-600 text-xs font-bold hover:underline flex gap-1 items-center"
              >
                <Copy size={12} /> Copy
              </button>
            </div>
            <div className="font-mono font-bold text-slate-800 text-center text-lg tracking-wider">
              {content}
            </div>
          </div>
        </div>

        <div className="mt-6 text-center">
          <div className="flex items-center justify-center gap-2 text-green-600 text-sm font-medium animate-pulse">
            <Loader2 className="animate-spin w-4 h-4" /> Đang chờ xác nhận thanh
            toán...
          </div>
        </div>
      </div>
    </div>
  );
}
