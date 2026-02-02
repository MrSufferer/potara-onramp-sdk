import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { PublicKey } from "@solana/web3.js";
import { useMemo } from "react";

export function useSolanaWallet() {
  const { connection } = useConnection();
  const {
    publicKey,
    wallet,
    connected,
    connecting,
    disconnecting,
    connect,
    disconnect,
    sendTransaction,
  } = useWallet();

  const address = useMemo(() => {
    return publicKey?.toBase58();
  }, [publicKey]);

  const isConnected = connected && !!publicKey;

  return {
    connection,
    publicKey,
    address,
    wallet,
    connected: isConnected,
    connecting,
    disconnecting,
    connect,
    disconnect,
    sendTransaction,
    // Helper to check if address is valid
    isValidAddress: (addr: string): boolean => {
      try {
        new PublicKey(addr);
        return true;
      } catch {
        return false;
      }
    },
  };
}


