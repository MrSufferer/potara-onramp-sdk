import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import React, { useEffect } from "react";
import { useSolanaWallet } from "../../hooks/use-solana-wallet";
import { Button } from "../ui/button";

interface ConnectWalletViewProps {
  onConnected: () => Promise<void>;
}

export const ConnectWalletView: React.FC<ConnectWalletViewProps> = ({
  onConnected,
}) => {
  const { connected, connect, connecting } = useSolanaWallet();
  const { setVisible } = useWalletModal();

  useEffect(() => {
    if (connected) {
      onConnected();
    }
  }, [connected, onConnected]);

  const handleConnect = () => {
    setVisible(true);
  };

  return (
    <div className="flex flex-col items-center justify-center h-full space-y-8 bg-white/5 rounded-xl shadow-sm p-8 border border-white/[0.16]">
      <div className="w-16 h-16 mb-4">
        <img
          src="/ping-pay-logo.png"
          alt="Potara Logo"
          className="w-full h-full object-contain"
        />
      </div>

      <h2 className="text-xl font-medium text-white text-center">
        Connect Your Solana Wallet
      </h2>

      <p className="text-white/60 text-center text-sm mb-4">
        Connect your Solana wallet to start the private onramp process
      </p>

      <Button
        onClick={handleConnect}
        disabled={connecting || connected}
        className="px-8 py-3 bg-[#AF9EF9] text-black font-semibold hover:bg-[#9B8AE8] transition-all duration-300 ease-in-out"
      >
        {connecting
          ? "Connecting..."
          : connected
            ? "Connected"
            : "Select Wallet"}
      </Button>
    </div>
  );
};
