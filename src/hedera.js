// Hedera client helpers for the agent's own testnet account.
// Operator key comes from env only. All transactions are testnet.
import {
  AccountBalanceQuery,
  Client,
  PrivateKey,
  TopicCreateTransaction,
  TopicMessageSubmitTransaction,
  TransactionRecordQuery,
} from "@hiero-ledger/sdk";
import { CONFIG } from "./config.js";

let _client = null;

export function getClient() {
  if (_client) return _client;
  if (!CONFIG.accountId || !CONFIG.privateKey) {
    throw new Error("HEDERA_ACCOUNT_ID / HEDERA_PRIVATE_KEY not set");
  }
  const key = PrivateKey.fromString(CONFIG.privateKey);
  const client = Client.forTestnet();
  client.setOperator(CONFIG.accountId, key);
  _client = client;
  return client;
}

export async function getAgentBalanceTinybars() {
  const client = getClient();
  const bal = await new AccountBalanceQuery()
    .setAccountId(CONFIG.accountId)
    .execute(client);
  return Number(bal.hbars.toTinybars());
}

export async function createLedgerTopic() {
  const client = getClient();
  const key = PrivateKey.fromString(CONFIG.privateKey);
  const tx = await new TopicCreateTransaction()
    .setTopicMemo("BriefAgent revenue/cost ledger — ETHGlobal Agentic Markets")
    .setAdminKey(key)
    .setSubmitKey(key)
    .execute(client);
  const receipt = await tx.getReceipt(client);
  const topicId = receipt.topicId.toString();
  const record = await new TransactionRecordQuery()
    .setTransactionId(tx.transactionId)
    .execute(client);
  return {
    topicId,
    createTxId: tx.transactionId.toString(),
    feeTinybars: Number(record.transactionFee.toTinybars()),
  };
}

// Submit one ledger message. Returns tx id + the exact fee charged (tinybars),
// read from the transaction record so LEDGER.md can reconcile exactly.
export async function submitLedgerMessage(messageObj) {
  const client = getClient();
  const bytes = Buffer.from(JSON.stringify(messageObj), "utf8");
  if (bytes.length > 4096) {
    throw new Error(`ledger message ${bytes.length} bytes exceeds HIP-993 4096 limit`);
  }
  const tx = await new TopicMessageSubmitTransaction()
    .setTopicId(CONFIG.topicId)
    .setMessage(bytes)
    .execute(client);
  const receipt = await tx.getReceipt(client);
  if (receipt.status.toString() !== "SUCCESS") {
    throw new Error(`HCS submit status: ${receipt.status}`);
  }
  const record = await new TransactionRecordQuery()
    .setTransactionId(tx.transactionId)
    .execute(client);
  return {
    txId: tx.transactionId.toString(),
    feeTinybars: Number(record.transactionFee.toTinybars()),
  };
}
