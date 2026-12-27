import { setChainClock } from "./data";
import {
  BrowserProvider,
  Contract,
  JsonRpcProvider,
  formatEther,
  parseEther,
  keccak256,
  toUtf8Bytes,
  getAddress,
} from "ethers";

export const abi = [
  "function nextCampaignId() view returns(uint256)",
  "function MAX_METADATA_BYTES() view returns(uint256)",
  "function campaigns(uint256) view returns(address creator,uint256 goal,uint256 deadline,bytes32 hash)",
  "function milestones(uint256,uint256) view returns(uint256 share,uint256 due)",
  "function milestoneDueDate(uint256,uint256) view returns(uint256)",
  "function createCampaign(uint256,uint256,uint256[],uint256[],string) returns(uint256)",
  "function vote(uint256,bool)",
  "function pledge(uint256) payable",
  ...[
    "submitMilestone",
    "finalizeVote",
    "withdrawMilestone",
    "claimRefund",
    "claimRemaining",
    "cancelOverdue",
    "settleFunding",
  ].map((n) => "function " + n + "(uint256)"),
  ...[
    "totalRaised",
    "totalReleased",
    "fundingStatus",
    "currentMilestone",
    "votingRound",
    "votingDeadline",
    "milestoneRejections",
    "milestoneCount",
    "pendingPayout",
    "dueDateExtension",
    "createdAtBlock",
  ].map((n) => "function " + n + "(uint256) view returns(uint256)"),
  "function campaignCancelled(uint256) view returns(bool)",
  "function contributions(uint256,address) view returns(uint256)",
  "function remainingClaimed(uint256,address) view returns(bool)",
  "function hasVoted(uint256,uint256,address) view returns(bool)",
  "function voteTallies(uint256,uint256) view returns(uint256,uint256)",
  "event CampaignCreated(uint256 indexed id,address indexed creator,uint256 goal)",
  "event CampaignMetadata(uint256 indexed id,string metadata)",
  "event Refunded(uint256 indexed id,address indexed backer,uint256 amount)",
  "error InvalidGoal()",
  "error InvalidFundingDeadline()",
  "error InvalidMilestoneArrays()",
  "error InvalidMilestoneShare(uint256 index)",
  "error InvalidMilestoneDueDate(uint256 index)",
  "error InvalidTotalShare(uint256 total)",
  "error MetadataTooLong(uint256 length)",
  "error CampaignNotFound(uint256 id)",
  "error FundingClosed(uint256 id)",
  "error EmptyPledge()",
  "error CreatorCannotPledge(uint256 id)",
  "error FundingStillOpen(uint256 id)",
  "error FundingAlreadySettled(uint256 id)",
  "error CampaignNotFailed(uint256 id)",
  "error NothingToRefund(uint256 id)",
  "error RefundTransferFailed()",
  "error NotCampaignCreator(uint256 id)",
  "error CampaignNotFunded(uint256 id)",
  "error NoMilestonesRemaining(uint256 id)",
  "error MilestoneOverdue(uint256 id, uint256 milestoneIndex)",
  "error VoteAlreadyOpened(uint256 id)",
  "error VotingNotOpen(uint256 id)",
  "error NotABacker(uint256 id)",
  "error AlreadyVoted(uint256 id)",
  "error VoteStillOpen(uint256 id)",
  "error CampaignAlreadyCancelled(uint256 id)",
  "error NothingToWithdraw(uint256 id)",
  "error PayoutTransferFailed()",
  "error MilestoneNotOverdue(uint256 id, uint256 milestoneIndex)",
  "error VoteAwaitingFinalization(uint256 id)",
  "error CampaignNotCancelled(uint256 id)",
  "error RemainingAlreadyClaimed(uint256 id)",
];
export const networks = {
  sepolia: {
    id: 11155111,
    rpc: "https://ethereum-sepolia-rpc.publicnode.com",
    label: "Sepolia",
  },
  local: { id: 31337, rpc: "http://127.0.0.1:8545", label: "Local Hardhat" },
};
export const eth = (v) => formatEther(v).replace(/\.0$/, "");
// Must match MAX_METADATA_BYTES in the contract.
export const MAX_METADATA_BYTES = 2048;
// The public text of a campaign, published on-chain as a JSON string.
export const metadataJson = (form) =>
  JSON.stringify({
    name: form.name.trim(),
    desc: form.desc.trim(),
    ms: form.ms.map((m) => ({
      name: m.name.trim(),
      deliverable: m.deliverable.trim(),
    })),
  });
export const metadataBytes = (form) =>
  toUtf8Bytes(metadataJson(form)).length;
export const dateSeconds = (value) =>
  Math.floor(new Date(value).getTime() / 1000);
export function createArgs(form) {
  return [
    parseEther(form.goal),
    dateSeconds(form.deadline),
    form.ms.map((m) => Math.round(Number(m.share) * 100)),
    form.ms.map((m) => dateSeconds(m.due)),
    metadataJson(form),
  ];
}
// Mirrors the contract: 30% of the money raised, rounded up to a whole wei.
export const quorumOf = (raised) =>
  (raised / 10n) * 3n + ((raised % 10n) * 3n + 9n) / 10n;
export async function reader(cfg) {
  const net = networks[cfg.net],
    provider = new JsonRpcProvider(net.rpc);
  if (Number((await provider.getNetwork()).chainId) !== net.id)
    throw Error("RPC network mismatch.");
  const address = getAddress(cfg.address);
  if ((await provider.getCode(address)) === "0x")
    throw Error("No contract at that address on " + net.label + ".");
  return new Contract(address, abi, provider);
}
// Campaign text never changes once published, so each one is fetched once.
const metaCache = new Map();
async function readMetadata(c, cfg, id, hash) {
  const key = cfg.net + ":" + cfg.address.toLowerCase() + ":" + id;
  if (metaCache.has(key)) return metaCache.get(key);
  let meta = null;
  try {
    const block = Number(await c.createdAtBlock(id));
    const [log] = await c.queryFilter(
      c.filters.CampaignMetadata(id),
      block,
      block,
    );
    const text = log?.args.metadata;
    // Only trust text whose hash matches the one stored with the campaign.
    if (text && keccak256(toUtf8Bytes(text)) === hash) {
      const raw = JSON.parse(text);
      if (raw && typeof raw === "object") meta = raw;
    }
  } catch (e) {
    if (e instanceof SyntaxError) meta = null;
    else return null; // a network error: try again on the next refresh
  }
  metaCache.set(key, meta);
  return meta;
}
async function refundedTo(c, id, account, fromBlock) {
  try {
    const logs = await c.queryFilter(
      c.filters.Refunded(id, account),
      fromBlock,
    );
    return logs.length > 0;
  } catch {
    return false; // some RPCs limit log ranges; the panel then just omits it
  }
}
export async function loadLive(c, cfg, account) {
  const block = await c.runner.getBlock("latest"),
    opts = { blockTag: block.number },
    now = block.timestamp;
  // Countdowns follow the chain's clock, which can differ from this computer's
  // (for example on a local node after skipping time).
  setChainClock(now);
  const count = Number(await c.nextCampaignId(opts)) - 1,
    rows = [];
  for (let id = count; id > 0; id--) {
    const [
      info,
      raised,
      released,
      status,
      index,
      round,
      close,
      cancelled,
      rejections,
      msCount,
      pending,
      extension,
    ] = await Promise.all(
      [
        "campaigns",
        "totalRaised",
        "totalReleased",
        "fundingStatus",
        "currentMilestone",
        "votingRound",
        "votingDeadline",
        "campaignCancelled",
        "milestoneRejections",
        "milestoneCount",
        "pendingPayout",
        "dueDateExtension",
      ].map((n) => c[n](id, opts)),
    );
    const meta = await readMetadata(c, cfg, id, info.hash);
    const ms = await Promise.all(
      Array.from({ length: Number(msCount) }, async (_, i) => {
        const [m, due] = await Promise.all([
          c.milestones(id, i, opts),
          c.milestoneDueDate(id, i, opts),
        ]);
        return {
          name: meta?.ms?.[i]?.name || "Milestone " + (i + 1),
          deliverable: meta?.ms?.[i]?.deliverable,
          share: Number(m.share) / 100,
          amount: eth((raised * m.share) / 10000n),
          // Extensions move every date, but a finished milestone keeps the date it had.
          due: i < Number(index) ? Number(m.due) : Number(due),
        };
      }),
    );
    const i = Number(index);
    const st = cancelled
      ? "Cancelled"
      : status === 2n
        ? "Goal missed"
        : status === 0n
          ? now < Number(info.deadline)
            ? "Funding"
            : "Awaiting settlement"
          : i >= ms.length
            ? "Completed"
            : close > 0n
              ? now < Number(close)
                ? "Voting open"
                : "Vote closed"
              : now >= ms[i].due
                ? "Overdue"
                : rejections > 0n
                  ? "Redo requested"
                  : "In progress";
    const [weight, voted, claimed, tally] = await Promise.all([
      account ? c.contributions(id, account, opts) : 0n,
      account && close > 0n ? c.hasVoted(id, round, account, opts) : false,
      account ? c.remainingClaimed(id, account, opts) : false,
      close > 0n ? c.voteTallies(id, round, opts) : [0n, 0n],
    ]);
    const refunded =
      st === "Goal missed" && account && weight === 0n
        ? await refundedTo(c, id, account, Number(await c.createdAtBlock(id)))
        : false;
    const unreleased = raised - released,
      quorum = quorumOf(raised),
      turnout = tally[0] + tally[1];
    rows.push({
      id,
      name: meta?.name || "Campaign #" + id,
      desc: meta?.desc || "This campaign's description could not be loaded.",
      goal: eth(info.goal),
      goalMet: raised >= info.goal,
      raised: eth(raised),
      released: eth(released),
      remaining: eth(unreleased),
      owner: info.creator,
      deadline: Number(info.deadline),
      close: Number(close),
      index: i,
      ms,
      st,
      weight: eth(weight),
      voted,
      claimed,
      refunded,
      // What this account gets from claimRemaining after a cancellation.
      share: raised > 0n ? eth((weight * unreleased) / raised) : "0",
      pending: eth(pending),
      extended: extension > 0n,
      tally: [eth(tally[0]), eth(tally[1])],
      turnout: eth(turnout),
      quorum: eth(quorum),
      // The result finalizeVote will apply if no one else votes.
      passing: turnout >= quorum && tally[0] > tally[1],
      rejections: Number(rejections),
    });
  }
  return rows;
}
export async function send(cfg, account, method, args, update) {
  const provider = new BrowserProvider(window.ethereum),
    signer = await provider.getSigner(account);
  if (Number((await provider.getNetwork()).chainId) !== networks[cfg.net].id)
    throw Error("Switch to the campaign network first.");
  const c = new Contract(cfg.address, abi, signer);
  await c[method].staticCall(...args);
  update("Confirm in your wallet…");
  const tx = await c[method](...args);
  update("Pending · " + tx.hash);
  const receipt = await tx.wait();
  if (receipt.status !== 1) throw Error("Transaction reverted.");
  return receipt;
}
