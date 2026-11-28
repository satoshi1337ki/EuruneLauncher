import { useEffect, useRef } from "react";
import { SkinViewer } from "skinview3d";

type Props = {
  skinUrl: string | null;
  capeUrl: string | null;
};

export function SkinViewer3D({ skinUrl, capeUrl }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const viewerRef = useRef<SkinViewer | null>(null);

  useEffect(() => {
    if (!canvasRef.current) return;

    const viewer = new SkinViewer({
      canvas: canvasRef.current,
      width: 260,
      height: 300
    });
    viewer.autoRotate = true;
    viewer.autoRotateSpeed = 1.1;
    viewer.controls.enableZoom = false;
    viewer.controls.enablePan = false;
    viewerRef.current = viewer;

    return () => {
      viewer.dispose();
      viewerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;

    if (skinUrl) {
      viewer.loadSkin(skinUrl);
    }
    if (capeUrl) {
      viewer.loadCape(capeUrl);
    } else {
      viewer.loadCape(null);
    }
  }, [skinUrl, capeUrl]);

  return <canvas ref={canvasRef} className="skin-canvas" />;
}
