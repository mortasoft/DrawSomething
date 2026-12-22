import React from 'react';
import { QRCodeSVG } from 'qrcode.react';

interface ShareQrCodeProps {
  value: string;
  label?: string;
  size?: number;
}

export const ShareQrCode: React.FC<ShareQrCodeProps> = ({
  value,
  label,
  size = 152,
}) => (
  <div className="flex flex-col items-center gap-1.5">
    <div className="p-2.5 rounded-2xl bg-white border-[3px] border-ink shadow-hard-3">
      <QRCodeSVG
        value={value}
        size={size}
        level="M"
        marginSize={0}
        bgColor="#FFFFFF"
        fgColor="#1E1B4B"
      />
    </div>
    {label && (
      <span className="text-xs font-extrabold uppercase tracking-wider text-slate-600 text-center">
        {label}
      </span>
    )}
  </div>
);
