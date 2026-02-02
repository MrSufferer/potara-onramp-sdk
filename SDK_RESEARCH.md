# Privacy SDK Research: ShadowWire & Privacy-Cash

## ShadowWire SDK (@radr/shadowwire v1.1.15)

### Initialization
```typescript
import { ShadowWireClient } from '@radr/shadowwire';

const client = new ShadowWireClient({
  apiKey?: string,
  apiBaseUrl?: string,
  network?: 'mainnet-beta',
  debug?: boolean
});
```

### Key Methods

#### 1. Deposit
```typescript
deposit(request: DepositRequest): Promise<DepositResponse>

interface DepositRequest {
  wallet: string;        // Wallet address
  amount: number;        // Amount (in base units)
  token_mint?: string;   // Optional token mint (defaults to SOL)
}

interface DepositResponse {
  success: boolean;
  unsigned_tx_base64: string;  // ⚠️ Returns UNSIGNED transaction
  pool_address: string;
  user_balance_pda: string;
  amount: number;
}
```
**Important:** Returns unsigned transaction - requires wallet signing!

#### 2. Withdraw
```typescript
withdraw(request: WithdrawRequest): Promise<WithdrawResponse>

interface WithdrawRequest {
  wallet: string;
  amount: number;
  token_mint?: string;
  signed_tx?: string;    // Optional - can provide signed tx
}

interface WithdrawResponse {
  success: boolean;
  amount_withdrawn: number;
  fee: number;
  tx_signature?: string;         // If signed_tx provided
  unsigned_tx_base64?: string;  // If no signed_tx provided
  error?: string;
}
```
**Important:** Can return unsigned transaction - requires wallet signing!

#### 3. Get Balance
```typescript
getBalance(wallet: string, token?: TokenSymbol): Promise<PoolBalance>

interface PoolBalance {
  wallet: string;
  available: number;
  deposited: number;
  withdrawn_to_escrow: number;
  migrated: boolean;
  pool_address: string;
}
```

#### 4. Transfer (Direct Transfer)
```typescript
transfer(request: TransferRequest): Promise<TransferResponse>

interface TransferRequest {
  sender: string;
  recipient: string;
  amount: number;
  token: TokenSymbol;      // 'SOL' | 'USDC' | etc.
  type: TransferType;      // 'internal' | 'external'
  wallet?: WalletAdapter;  // Optional wallet adapter for signing
}

interface TransferResponse {
  success: boolean;
  tx_signature: string;
  amount_sent: number | null;  // null if internal (hidden)
  amount_hidden: boolean;
}
```

#### 5. Fee Calculation
```typescript
calculateFee(amount: number, token: TokenSymbol): {
  fee: number;
  feePercentage: number;
  netAmount: number;
}
```

### Supported Tokens
```typescript
type TokenSymbol = "SOL" | "RADR" | "USDC" | "ORE" | "BONK" | "JIM" | "GODL" | "HUSTLE" | "ZEC" | "CRT" | "BLACKCOIN" | "GIL" | "ANON" | "WLFI" | "USD1" | "AOL" | "IQLABS" | "SANA" | "POKI" | "RAIN" | "HOSICO" | "SKR"
```

### Key Characteristics
- ✅ Returns unsigned transactions (requires wallet signing)
- ✅ Supports 22+ tokens
- ✅ Has direct transfer methods (internal/external)
- ✅ Fee calculation utilities
- ⚠️ Requires WalletAdapter for signing transactions
- ⚠️ Network is hardcoded to 'mainnet-beta' (no devnet support in types)

---

## Privacy-Cash SDK (privacycash v1.1.11)

### Initialization
```typescript
import { PrivacyCash } from 'privacycash';

const privacyCash = new PrivacyCash({
  RPC_url: string,
  owner: string | number[] | Uint8Array | Keypair,  // ⚠️ Requires keypair/owner
  enableDebug?: boolean
});
```
**Important:** Requires owner (keypair) in constructor - SDK signs transactions internally!

### Key Methods

#### 1. Deposit SOL
```typescript
deposit({ lamports: number }): Promise<{ tx: string }>
```
Returns signed transaction string.

#### 2. Deposit USDC
```typescript
depositUSDC({ base_units: number }): Promise<{ tx: string }>
```
Returns signed transaction string.

#### 3. Deposit SPL Token
```typescript
depositSPL({ 
  base_units?: number,
  amount?: number,
  mintAddress: PublicKey | string 
}): Promise<{ tx: string }>
```
Returns signed transaction string.

#### 4. Withdraw SOL
```typescript
withdraw({ 
  lamports: number,
  recipientAddress?: string,
  referrer?: string 
}): Promise<{
  isPartial: boolean;
  tx: string;
  recipient: string;
  amount_in_lamports: number;
  fee_in_lamports: number;
}>
```
Returns signed transaction and details.

#### 5. Withdraw USDC
```typescript
withdrawUSDC({ 
  base_units: number,
  recipientAddress?: string,
  referrer?: string 
}): Promise<{
  isPartial: boolean;
  tx: string;
  recipient: string;
  base_units: number;
  fee_base_units: number;
}>
```

#### 6. Withdraw SPL Token
```typescript
withdrawSPL({ 
  base_units?: number,
  amount?: number,
  mintAddress: PublicKey | string,
  recipientAddress?: string,
  referrer?: string 
}): Promise<{
  isPartial: boolean;
  tx: string;
  recipient: string;
  base_units: number;
  fee_base_units: number;
}>
```

#### 7. Get Balance
```typescript
// SOL
getPrivateBalance(abortSignal?: AbortSignal): Promise<{ lamports: number }>

// USDC
getPrivateBalanceUSDC(): Promise<{
  base_units: number;
  amount: number;
  lamports: number;
}>

// SPL Token
getPrivateBalanceSpl(mintAddress: PublicKey | string): Promise<{
  base_units: number;
  amount: number;
  lamports: number;
}>
```

### Key Characteristics
- ✅ Returns signed transactions (SDK signs internally)
- ✅ Requires keypair in constructor
- ✅ Separate methods for SOL/USDC/SPL tokens
- ✅ Supports referrer addresses
- ✅ Has cache management (clearCache())
- ⚠️ No direct transfer methods (only deposit/withdraw pattern)
- ⚠️ Owner must be provided at construction time

---

## Comparison for Our Use Case

### For Deposit (After Coinbase On-Ramp)

**ShadowWire:**
```typescript
// 1. Get unsigned transaction
const depositResponse = await client.deposit({
  wallet: coinbaseAddress,
  amount: usdcAmount,
  token_mint: usdcMintAddress
});

// 2. Sign transaction (requires wallet)
const signedTx = await wallet.signTransaction(depositResponse.unsigned_tx_base64);

// 3. Send signed transaction
await connection.sendRawTransaction(signedTx);
```

**Privacy-Cash:**
```typescript
// 1. Create instance with owner keypair
const privacyCash = new PrivacyCash({
  RPC_url: rpcUrl,
  owner: coinbaseKeypair  // ⚠️ Need keypair from Coinbase address
});

// 2. Deposit (returns signed tx)
const result = await privacyCash.depositUSDC({
  base_units: usdcAmount
});

// 3. Send transaction
await connection.sendRawTransaction(result.tx);
```

### For Withdraw (Before Swap)

**ShadowWire:**
```typescript
// 1. Get unsigned withdrawal transaction
const withdrawResponse = await client.withdraw({
  wallet: shieldedAddress,
  amount: swapAmount,
  token_mint: usdcMintAddress
});

// 2. Sign and send
const signedTx = await wallet.signTransaction(withdrawResponse.unsigned_tx_base64);
await connection.sendRawTransaction(signedTx);
```

**Privacy-Cash:**
```typescript
// 1. Withdraw (returns signed tx)
const result = await privacyCash.withdrawUSDC({
  base_units: swapAmount,
  recipientAddress: swapIntermediateAddress
});

// 2. Send transaction
await connection.sendRawTransaction(result.tx);
```

## Key Implementation Considerations

### ShadowWire
- ✅ More flexible (can use any wallet adapter)
- ✅ Has transfer methods (can skip deposit/withdraw)
- ⚠️ Requires wallet signing for all operations
- ⚠️ Need to handle unsigned transactions

### Privacy-Cash
- ✅ Simpler API (returns signed transactions)
- ✅ No wallet adapter needed
- ⚠️ Requires keypair in constructor (need Coinbase address keypair)
- ⚠️ Only deposit/withdraw pattern (no direct transfers)

## Questions to Resolve

1. **Coinbase Keypair Access:** 
   - Can we get the private key for the Coinbase-generated address?
   - If not, Privacy-Cash won't work for deposits (needs keypair)

2. **Wallet Signing:**
   - Do we have wallet adapter available in backend?
   - ShadowWire requires wallet signing - need to handle this

3. **Transaction Flow:**
   - ShadowWire: Deposit → Sign → Send → Withdraw → Sign → Send
   - Privacy-Cash: Deposit (signed) → Send → Withdraw (signed) → Send

4. **Fee Estimation:**
   - ShadowWire: `calculateFee()` method available
   - Privacy-Cash: Fees returned in withdraw response

## Recommendation

**For Backend Implementation:**
- **ShadowWire** might be better if we can use wallet adapter
- **Privacy-Cash** requires keypair access which may not be available for Coinbase addresses

**For Frontend Implementation:**
- Both work, but Privacy-Cash is simpler (no signing needed)
- ShadowWire gives more control over signing process

