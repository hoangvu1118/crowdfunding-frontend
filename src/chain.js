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
  "function campaigns(uint256) view returns(address creator,uint256 goal,uint256 deadline,bytes32 hash)",
  "function milestones(uint256,uint256) view returns(uint256 share,uint256 due)",
  "function createCampaign(uint256,uint256,uint256[],uint256[],bytes32) returns(uint256)",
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
  ].map((n) => "function " + n + "(uint256) view returns(uint256)"),
  ...["milestoneApproved", "campaignCancelled"].map(
    (n) => "function " + n + "(uint256) view returns(bool)",
  ),
  "function contributions(uint256,address) view returns(uint256)",
  "function remainingClaimed(uint256,address) view returns(bool)",
  "function hasVoted(uint256,uint256,address) view returns(bool)",
  "function voteTallies(uint256,uint256) view returns(uint256,uint256)",
  "event CampaignCreated(uint256 indexed id,address indexed creator,uint256 goal)",
  "error InvalidGoal()",
  "error InvalidFundingDeadline()",
  "error InvalidMilestoneArrays()",
  "error InvalidMilestoneShare(uint256 index)",
  "error InvalidMilestoneDueDate(uint256 index)",
  "error InvalidTotalShare(uint256 total)",
  "error CampaignNotFound(uint256 id)",
  "error FundingClosed(uint256 id)",
  "error EmptyPledge()",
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
  "error MilestoneAlreadyApproved(uint256 id)",
  "error CampaignAlreadyCancelled(uint256 id)",
  "error MilestoneNotApproved(uint256 id)",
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
export const metadataHash = (data) =>
  keccak256(toUtf8Bytes(JSON.stringify(data)));
export const dateSeconds = (value) =>
  Math.floor(new Date(value).getTime() / 1000);
export function createArgs(form) {
  return [
    parseEther(form.goal),
    dateSeconds(form.deadline),
    form.ms.map((m) => Math.round(Number(m.share) * 100)),
    form.ms.map((m) => dateSeconds(m.due)),
    metadataHash(form),
  ];
}
export const metaKey = (cfg, hash) =>
  "tf:meta:" + cfg.net + ":" + cfg.address.toLowerCase() + ":" + hash;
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
export async function loadLive(c, cfg, account) {
  const block = await c.runner.getBlock("latest"),
    opts = { blockTag: block.number },
    now = block.timestamp;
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
      approved,
      cancelled,
      rejections,
    ] = await Promise.all(
      [
        "campaigns",
        "totalRaised",
        "totalReleased",
        "fundingStatus",
        "currentMilestone",
        "votingRound",
        "votingDeadline",
        "milestoneApproved",
        "campaignCancelled",
        "milestoneRejections",
      ].map((n) => c[n](id, opts)),
    );
    const raw = JSON.parse(
        localStorage.getItem(metaKey(cfg, info.hash)) || "null",
      ),
      meta = raw && metadataHash(raw) === info.hash ? raw : null,
      ms = [];
    for (let i = 0; ; i++) {
      let m;
      try {
        m = await c.milestones(id, i, opts);
      } catch (e) {
        if (e.code === "CALL_EXCEPTION") break;
        throw e;
      }
      ms.push({
        name: meta?.ms[i]?.name || "Milestone " + (i + 1),
        deliverable: meta?.ms[i]?.deliverable,
        share: Number(m.share) / 100,
        due: Number(m.due),
      });
    }
    const st = cancelled
      ? "Cancelled"
      : status === 2n
        ? "Funding ended"
        : status === 0n
          ? now < Number(info.deadline)
            ? "Funding"
            : "Awaiting settlement"
          : Number(index) >= ms.length
            ? "Completed"
            : approved
              ? "Payout ready"
              : close > 0n
                ? now < Number(close)
                  ? "Voting open"
                  : "Vote closed"
                : now >= ms[Number(index)].due
                  ? "Overdue"
                  : "In progress";
    const [weight, voted, claimed, tally] = await Promise.all([
      account ? c.contributions(id, account, opts) : 0n,
      account ? c.hasVoted(id, round, account, opts) : false,
      account ? c.remainingClaimed(id, account, opts) : false,
      c.voteTallies(id, round, opts),
    ]);
    rows.push({
      id,
      name: meta?.name || "Campaign #" + id,
      desc: meta?.desc || "Campaign metadata is unavailable in this browser.",
      goal: eth(info.goal),
      raised: eth(raised),
      released: eth(released),
      remaining: eth(raised - released),
      owner: info.creator,
      deadline: Number(info.deadline),
      close: Number(close),
      index: Number(index),
      ms,
      st,
      weight: eth(weight),
      voted,
      claimed,
      tally: [eth(tally[0]), eth(tally[1])],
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
