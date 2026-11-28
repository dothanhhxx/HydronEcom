"use client";

// Bọc cảnh 3D: nạp three.js khi cần, hiện ảnh dựng 2D trong lúc tải hoặc khi máy không hỗ trợ WebGL.
import dynamic from "next/dynamic";
import { forwardRef, useState } from "react";
import type { Customization, CustomLayer, Shape } from "@/shared/types/product.types";
import BottleRender from "./BottleRender";
import type { BottleSceneHandle } from "./BottleScene";

export type { BottleSceneHandle };

const Scene = dynamic(() => import("./BottleScene"), { ssr: false });

type Props = {
  shape: Shape;
  hex: string;
  lid?: string;
  size: string;
  custom?: Customization;
  showcase?: boolean;
  label?: string;
  /** Trình thiết kế: chọn / kéo thả / xoay / phóng to chi tiết ngay trên bình. */
  editable?: boolean;
  selectedId?: string | null;
  onSelect?: (id: string | null) => void;
  onLayerChange?: (id: string, patch: Partial<CustomLayer>) => void;
  onLayerDelete?: (id: string) => void;
};

const Bottle3D = forwardRef<BottleSceneHandle, Props>(function Bottle3D({ label, ...props }, ref) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    const { shape, hex, lid, size, custom } = props;
    return <BottleRender shape={shape} hex={hex} lid={lid} size={size} custom={custom} label={label} />;
  }
  return (
    <div role="img" aria-label={label ?? "Mô hình 3D bình Hydron, kéo để xoay"} style={{ position: "absolute", inset: 0 }}>
      <Scene ref={ref} {...props} onFail={() => setFailed(true)} />
    </div>
  );
});

export default Bottle3D;
