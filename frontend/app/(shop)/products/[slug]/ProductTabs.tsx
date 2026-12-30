"use client";

import React from "react";
import { ShieldCheck, Star, Truck } from "lucide-react";

export function TabsNav({
  activeTab,
  setActiveTab,
}: {
  activeTab: string;
  setActiveTab: (tab: string) => void;
}) {
  return (
    <div className="flex gap-8 border-b border-gray-200 mb-8 overflow-x-auto">
      {["description", "reviews", "policy"].map((tab) => (
        <button
          key={tab}
          onClick={() => setActiveTab(tab)}
          className={`pb-4 text-sm font-bold uppercase tracking-wide transition-all relative whitespace-nowrap ${
            activeTab === tab
              ? "text-green-600"
              : "text-gray-500 hover:text-slate-800"
          }`}
        >
          {tab === "description"
            ? "Mô tả chi tiết"
            : tab === "reviews"
              ? "Đánh giá"
              : "Chính sách"}
          {activeTab === tab && (
            <span className="absolute bottom-0 left-0 w-full h-0.5 bg-green-600" />
          )}
        </button>
      ))}
    </div>
  );
}

export function StarRating({
  rating,
  max = 5,
  size = 16,
}: {
  rating: number;
  max?: number;
  size?: number;
}) {
  return (
    <div className="flex text-yellow-400 gap-0.5">
      {Array.from({ length: max }).map((_, i) => (
        <Star
          key={i}
          size={size}
          fill={i + 1 <= rating ? "currentColor" : "none"}
          className={i + 1 > rating ? "text-gray-300" : ""}
        />
      ))}
    </div>
  );
}

export function ProductPolicyPanel() {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-6 animate-in fade-in">
      <div className="bg-green-50 p-6 rounded-2xl border border-green-100">
        <h4 className="font-bold text-green-800 mb-2 flex items-center gap-2">
          <Truck size={20} /> Chính sách giao hàng
        </h4>
        <p className="text-sm text-green-700 leading-relaxed">
          Giao hàng nhanh trong 2h nội thành. Miễn phí vận chuyển cho đơn hàng
          từ 500.000đ. Đảm bảo thực phẩm luôn tươi ngon khi đến tay khách hàng.
        </p>
      </div>
      <div className="bg-blue-50 p-6 rounded-2xl border border-blue-100">
        <h4 className="font-bold text-blue-800 mb-2 flex items-center gap-2">
          <ShieldCheck size={20} /> Cam kết chất lượng
        </h4>
        <p className="text-sm text-blue-700 leading-relaxed">
          Đổi trả miễn phí trong 24h nếu sản phẩm hư hỏng, dập nát. Sản phẩm đạt
          chuẩn VietGAP, GlobalGAP. Truy xuất nguồn gốc rõ ràng qua mã QR.
        </p>
      </div>
    </div>
  );
}
