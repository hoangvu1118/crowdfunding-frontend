import React, { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import { parseEther, formatEther, isAddress, Interface } from "ethers";
import {
  abi,
  networks,
  reader,
  loadLive,
  send,
  createArgs,
  metadataBytes,
  MAX_METADATA_BYTES,
  dateSeconds,
} from "./chain";
import {
  examples,
  blankForm,
  blankMilestone,
  route,
  go,
  time,
  until,
  actionFor,
  canWithdraw,
  nowSeconds,
  withDerived,
  demoApply,
  setClockOffset,
  REDO_DAYS,
  NEXT_DAYS,
  VOTING_DAYS,
} from "./data";
import "./style.css";

const preview = { net: "demo", address: "" };
const ENDED = ["Goal missed", "Cancelled", "Completed"];
const short = (s) => s.slice(0, 6) + "…" + s.slice(-4);
const stored = (key, fallback) => {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
};
const message = (e) =>
  e.code === 4001 || e.code === "ACTION_REJECTED"
    ? "Wallet request cancelled."
    : e.revert?.name || e.shortMessage || e.message || "Request failed.";
function Badge({ children, active }) {
  return (
    <span className={"badge " + (active ? "active" : "")}>
      <i />
      {children}
    </span>
  );
}
function App() {
  const [path, setPath] = useState(route),
    [cfg, setCfg] = useState(() => stored("tf:network", preview)),
    [setup, setSetup] = useState(false);
  const [wallet, setWallet] = useState(""),
    [chain, setChain] = useState(0),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false);
  const [samples, setSamples] = useState(() =>
      stored("tf:examples:v2", examples()),
    ),
    [live, setLive] = useState([]),
    [loading, setLoading] = useState(false),
    [rev, refresh] = useState(0),
    [skew, setSkew] = useState(() => stored("tf:demo-skew", 0));
  const [form, setForm] = useState(() => stored("tf:draft", blankForm())),
    [dataErr, setDataErr] = useState(""),
    [filter, setFilter] = useState("All campaigns");
  // Demo campaigns run on this computer's clock plus any time skipped.
  if (cfg.net === "demo") setClockOffset(skew);
  const lock = useRef(false),
    // Set when a finished transaction moves to another page, so its notice stays.
    keep = useRef(false),
    demo = cfg.net === "demo",
    items = demo ? samples.map(withDerived) : live;
  useEffect(() => {
    const fn = () => {
      setPath(route());
      window.scrollTo(0, 0);
      if (keep.current) keep.current = false;
      else if (!lock.current) setNotice("");
    };
    window.addEventListener("hashchange", fn);
    return () => window.removeEventListener("hashchange", fn);
  }, []);
  useEffect(() => {
    const p = window.ethereum;
    if (!p) return;
    let active = true;
    const accounts = (a) => {
        if (active) setWallet(a[0] || "");
      },
      net = (n) => {
        if (active) setChain(Number(n));
      };
    p.request({ method: "eth_accounts" })
      .then(accounts)
      .catch(() => {});
    p.request({ method: "eth_chainId" })
      .then(net)
      .catch(() => {});
    p.on?.("accountsChanged", accounts);
    p.on?.("chainChanged", net);
    return () => {
      active = false;
      p.removeListener?.("accountsChanged", accounts);
      p.removeListener?.("chainChanged", net);
    };
  }, []);
  useEffect(() => {
    localStorage.setItem("tf:draft", JSON.stringify(form));
  }, [form]);
  useEffect(() => {
    localStorage.setItem("tf:examples:v2", JSON.stringify(samples));
  }, [samples]);
  useEffect(() => {
    localStorage.setItem("tf:demo-skew", JSON.stringify(skew));
  }, [skew]);
  useEffect(() => {
    let active = true,
      reading = false;
    setLive([]);
    setDataErr("");
    if (demo) {
      setLoading(false);
      return;
    }
    setLoading(true);
    async function read() {
      if (reading) return;
      reading = true;
      try {
        const c = await reader(cfg),
          data = await loadLive(c, cfg, wallet);
        if (active) {
          setLive(data);
          setDataErr("");
        }
      } catch (e) {
        if (active) setDataErr(message(e));
      } finally {
        reading = false;
        if (active) setLoading(false);
      }
    }
    read();
    const id = setInterval(read, 15000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, [cfg, wallet, rev]);
  async function connect() {
    try {
      if (!window.ethereum)
        throw Error(
          "Open TrustFund in a wallet-enabled browser or install MetaMask.",
        );
      const a = await window.ethereum.request({
        method: "eth_requestAccounts",
      });
      setWallet(a[0] || "");
      setNotice("");
    } catch (e) {
      setNotice(message(e));
    }
  }
  async function switchNet() {
    try {
      await window.ethereum.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: "0x" + networks[cfg.net].id.toString(16) }],
      });
    } catch (e) {
      setNotice(message(e));
    }
  }
  async function run(method, args, change, onSuccess) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setNotice(demo ? "Applying demo action…" : "Checking transaction…");
    try {
      let receipt;
      if (demo) {
        setSamples(change);
      } else {
        receipt = await send(cfg, wallet, method, args, setNotice);
        refresh((v) => v + 1);
      }
      const before = location.hash;
      onSuccess?.(receipt);
      keep.current = location.hash !== before;
      setNotice(
        demo
          ? "Saved in this browser · Demo action complete."
          : "Transaction confirmed · " + receipt.hash,
      );
    } catch (e) {
      setNotice(message(e));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const wrong = !demo && wallet && chain !== networks[cfg.net].id;
  const c = items.find((v) => "campaign/" + v.id === path);
  const apply = (config) => {
    setCfg(config);
    localStorage.setItem("tf:network", JSON.stringify(config));
    setSetup(false);
    setFilter("All campaigns");
    go("explore");
  };
  return (
    <>
      <header>
        <div className="nav">
          <a href="#explore" className="brand">
            <i />
            TrustFund
          </a>
          <nav>
            <a
              className={!path.startsWith("create") ? "selected" : ""}
              href="#explore"
            >
              Explore
            </a>
            <a
              className={path.startsWith("create") ? "selected" : ""}
              href="#create"
            >
              Create campaign
            </a>
          </nav>
          <div className="wallet">
            <button disabled={busy} onClick={() => setSetup(true)}>
              {demo ? "Demo" : networks[cfg.net].label} ⌄
            </button>
            <button className="black" onClick={wrong ? switchNet : connect}>
              {wrong
                ? "Switch network"
                : wallet
                  ? short(wallet)
                  : "Connect wallet"}
            </button>
          </div>
        </div>
      </header>
      <main>
        {notice && (
          <div role="status" className="notice">
            {notice}
            {!busy && (
              <button onClick={() => setNotice("")} aria-label="Dismiss">
                ×
              </button>
            )}
          </div>
        )}
        {dataErr && (
          <div role="alert" className="notice">
            Campaign reads failed. {dataErr}
            <button onClick={() => refresh((v) => v + 1)}>Retry</button>
          </div>
        )}
        {path === "explore" ? (
          <>
            <div className="heading">
              <h1>Explore campaigns</h1>
              <p>
                Browse freely. Connect your wallet when you’re ready to pledge
                or vote.
              </p>
            </div>
            <div className="filters">
              {["All campaigns", "Funding", "Voting open", "Ended"].map((f) => (
                <button
                  key={f}
                  aria-pressed={filter === f}
                  className={filter === f ? "black" : ""}
                  onClick={() => setFilter(f)}
                >
                  {f}
                </button>
              ))}
            </div>
            <div className="grid">
              {items
                .filter(
                  (c) =>
                    filter === "All campaigns" ||
                    filter === c.st ||
                    (filter === "Ended" &&
                      ENDED.includes(c.st)),
                )
                .map((c) => (
                  <Card key={c.id} c={c} />
                ))}
            </div>
            {loading ? (
              <p>Loading campaigns…</p>
            ) : (
              !dataErr &&
              !items.some(
                (c) =>
                  filter === "All campaigns" ||
                  filter === c.st ||
                  (filter === "Ended" &&
                    ENDED.includes(c.st)),
              ) && <p>No campaigns in this view.</p>
            )}
          </>
        ) : path === "create" || path === "create/review" ? (
          <Create
            {...{
              form,
              setForm,
              review: path.endsWith("/review"),
              demo,
              wallet,
              wrong,
              connect,
              switchNet,
              busy,
            }}
            submit={() => {
              const args = createArgs(form),
                id = Math.max(0, ...samples.map((c) => c.id)) + 1;
              run(
                "createCampaign",
                args,
                (rows) => [
                  {
                    id,
                    name: form.name,
                    desc: form.desc,
                    goal: form.goal,
                    raised: "0",
                    released: "0",
                    remaining: "0",
                    deadline: dateSeconds(form.deadline),
                    index: 0,
                    weight: "0",
                    ms: form.ms.map((m) => ({
                      name: m.name,
                      deliverable: m.deliverable,
                      share: Number(m.share),
                      due: dateSeconds(m.due),
                    })),
                    st: "Funding",
                    pending: "0",
                    rejections: 0,
                  },
                  ...rows,
                ],
                (receipt) => {
                  let created = id;
                  if (receipt) {
                    const iface = new Interface(abi);
                    created = Number(
                      receipt.logs
                        .map((l) => {
                          try {
                            return iface.parseLog(l);
                          } catch {
                            return null;
                          }
                        })
                        .find((l) => l?.name === "CampaignCreated").args.id,
                    );
                  }
                  setForm(blankForm());
                  go("campaign/" + created);
                },
              );
            }}
          />
        ) : c ? (
          <Details
            key={c.id}
            {...{ c, demo, wallet, wrong, connect, switchNet, busy, run }}
          />
        ) : (
          <p>
            {loading ? "Loading campaign…" : "Campaign unavailable."}{" "}
            <a href="#explore">Explore campaigns</a>
          </p>
        )}
        <footer>
          <span className="tinybrand">◢ TrustFund</span>
          <span>
            {demo
              ? "Demo workspace · Sample funds, browser-local actions"
              : networks[cfg.net].label + " · " + short(cfg.address)}
          </span>
          {demo && (
            <span className="actions">
              <button disabled={busy} onClick={() => setSkew((v) => v + 86400)}>
                Skip ahead 1 day
              </button>
              <button
                disabled={busy}
                onClick={() => {
                  setSamples(examples());
                  setSkew(0);
                  setNotice("Demo reset.");
                }}
              >
                Reset demo
              </button>
            </span>
          )}
        </footer>
      </main>
      {setup && <Setup cfg={cfg} close={() => setSetup(false)} apply={apply} />}
    </>
  );
}
function cardLine(c) {
  const n = "Milestone " + (c.index + 1);
  switch (c.st) {
    case "Funding":
      return until(c.deadline);
    case "Awaiting settlement":
      return "Funding closed · Needs settling";
    case "Goal missed":
      return "Goal missed · Refunds available";
    case "Voting open":
      return n + " vote · " + until(c.close);
    case "Vote closed":
      return n + " vote ended · Needs finalizing";
    case "Redo requested":
      return n + " rejected · " + until(c.ms[c.index].due, "Resubmit due");
    case "In progress":
      return n + " · " + until(c.ms[c.index].due, "Due");
    case "Overdue":
      return n + " overdue · Backers can cancel";
    case "Cancelled":
      return "Cancelled · Backers reclaim " + c.remaining + " ETH";
    default:
      return "All milestones approved";
  }
}
function Card({ c }) {
  const pct = Math.round((Number(c.raised) / Number(c.goal)) * 100);
  return (
    <article className="card">
      {c.art != null ? (
        <img className="cover" src={"/project-" + c.art + ".webp"} alt="" />
      ) : (
        <div className="cover fallback">{c.name.slice(0, 1)}</div>
      )}
      <div className="cardbody">
        <Badge active={["Funding", "Voting open"].includes(c.st)}>{c.st}</Badge>
        <h2>{c.name}</h2>
        <div className="spread">
          <span>
            <b>
              {c.raised} of {c.goal} ETH
            </b>{" "}
            raised
          </span>
          <strong>{pct}%</strong>
        </div>
        <progress value={Math.min(100, pct)} max="100" />
        <p className="meta">{cardLine(c)}</p>
        <a className="btn black" href={"#campaign/" + c.id}>
          View campaign
        </a>
      </div>
    </article>
  );
}
function Setup({ cfg, close, apply }) {
  const [net, S] = useState(cfg.net),
    [address, A] = useState(cfg.address),
    [err, E] = useState(""),
    [pending, P] = useState(false);
  return (
    <div className="overlay">
      <section
        role="dialog"
        aria-modal="true"
        aria-label="Choose workspace"
        className="dialog"
      >
        <button className="x" aria-label="Close" onClick={close}>
          ×
        </button>
        <h2>Choose workspace</h2>
        <label>
          Network
          <select
            value={net}
            onChange={(e) => {
              S(e.target.value);
              E("");
            }}
          >
            <option value="demo">Demo workspace</option>
            <option value="sepolia">Sepolia testnet</option>
            <option value="local">Local Hardhat</option>
          </select>
        </label>
        {net !== "demo" && (
          <label>
            Crowdfunding contract address
            <input
              placeholder="0x…"
              value={address}
              onChange={(e) => A(e.target.value.trim())}
            />
          </label>
        )}
        <p>
          {net === "demo"
            ? "Explore sample campaigns without sending transactions."
            : "Use the deployed address of your TrustFund contract."}
        </p>
        {err && <p role="alert">{err}</p>}
        <button
          className="black"
          disabled={pending}
          onClick={async () => {
            if (net === "demo") return apply(preview);
            P(true);
            try {
              if (!isAddress(address))
                throw Error("Enter a valid Ethereum address.");
              const c = await reader({ net, address });
              await c.nextCampaignId();
              apply({ net, address });
            } catch (e) {
              E(message(e));
            } finally {
              P(false);
            }
          }}
        >
          {pending ? "Checking…" : "Open workspace"}
        </button>
      </section>
    </div>
  );
}
// How one milestone stands, for the list on the campaign page.
function milestoneState(c, i) {
  if (i < c.index) return "Approved";
  if (c.st === "Completed") return "Approved";
  if (c.st === "Goal missed") return "Not started";
  if (c.st === "Cancelled") return i === c.index ? "Not delivered" : "Cancelled";
  if (i > c.index) return "Upcoming";
  return (
    {
      Funding: "Upcoming",
      "Awaiting settlement": "Upcoming",
      "Voting open": "Voting open",
      "Vote closed": "Vote ended",
      "Redo requested": "Rejected 1 of 2",
      Overdue: "Overdue",
    }[c.st] || "In progress"
  );
}
function Details({ c, demo, wallet, wrong, connect, switchNet, busy, run }) {
  const [amount, A] = useState(""),
    [err, E] = useState(""),
    [proof, P] = useState(false);
  const [method, label] = actionFor(c, wallet, demo),
    withdraw = canWithdraw(c, wallet, demo),
    creator =
      !demo && !!wallet && c.owner?.toLowerCase() === wallet.toLowerCase(),
    backer = Number(c.weight) > 0,
    m = c.ms[c.index],
    n = c.index + 1,
    last = c.index + 1 === c.ms.length,
    vote = c.st === "Voting open" || c.st === "Vote closed";
  function act(name, yes = true) {
    let value = 0n;
    try {
      if (name === "pledge") {
        value = parseEther(amount);
        if (value <= 0n) throw Error();
      }
    } catch {
      E("Enter a positive ETH amount with up to 18 decimal places.");
      return;
    }
    E("");
    const args =
      name === "vote"
        ? [c.id, yes]
        : name === "pledge"
          ? [c.id, { value }]
          : [c.id];
    run(
      name,
      args,
      (rows) =>
        rows.map((row) =>
          row.id === c.id ? demoApply(row, name, { yes, value }) : row,
        ),
      () => A(""),
    );
  }
  const title = {
    Funding: "Back this project",
    "Awaiting settlement": "Settle funding",
    "Goal missed": "Goal missed",
    "Voting open": m && "Vote on " + m.name,
    "Vote closed": m && "Vote on " + m.name + " has ended",
    "Redo requested": "Milestone " + n + " was rejected",
    "In progress": "Milestone " + n + " in progress",
    Overdue: "Milestone " + n + " is overdue",
    Cancelled: "Campaign cancelled",
    Completed: "Campaign completed",
  }[c.st];
  const text = {
    Funding:
      "Pledges close " + time(c.deadline) + ". If " + c.goal +
      " ETH isn't raised by then, every backer can claim a full refund.",
    "Awaiting settlement":
      "Funding closed " + time(c.deadline) + " with " + c.raised + " of " +
      c.goal + " ETH. Anyone can settle it. " +
      (c.goalMet
        ? "The goal was reached, so settling starts milestone 1."
        : "The goal was missed, so settling lets backers claim refunds."),
    "Goal missed":
      "The campaign raised " + c.raised + " of " + c.goal +
      " ETH, short of its goal. Each backer can claim back their full pledge.",
    "Redo requested":
      m && "Backers rejected this milestone once. The creator must resubmit it by " +
      time(m.due) + ". A second rejection cancels the campaign and returns the remaining " +
      c.remaining + " ETH to backers.",
    "In progress":
      m && "The creator must submit “" + m.name + "” for a " + VOTING_DAYS +
      "-day backer vote by " + time(m.due) +
      ". If they miss that date, anyone can cancel the campaign and backers get the remaining funds back.",
    Overdue:
      m && "Milestone " + n + " was due " + time(m.due) +
      " and wasn't submitted. Anyone can cancel the campaign. Backers then share the remaining " +
      c.remaining + " ETH in proportion to their pledges.",
    Cancelled:
      "Backers share the " + c.remaining +
      " ETH that wasn't released to the creator, in proportion to their pledges." +
      (backer && !c.claimed ? " Your share is " + c.share + " ETH." : ""),
    Completed:
      "Backers approved every milestone, so the creator received all " +
      c.raised + " ETH.",
  }[c.st];
  const note = vote && c.voted
    ? "Your vote is recorded."
    : c.st === "Goal missed" && c.refunded
      ? "Refund claimed."
      : c.st === "Cancelled" && c.claimed
        ? "You claimed your share of the remaining funds."
        : c.st === "Funding" && creator
          ? "You created this campaign, so you can't pledge to it."
          : c.st === "Voting open" && creator
            ? "Backers vote on your milestone. Creators can't vote."
            : c.st === "Voting open"
              ? "Only backers of this campaign can vote."
              : ["In progress", "Redo requested"].includes(c.st)
                ? "Waiting for the creator to submit this milestone."
                : "No action available for this account.";
  return (
    <>
      <a className="back" href="#explore">
        ‹ Explore campaigns
      </a>
      <div className="detail">
        <section>
          <h1>{c.name}</h1>
          <p>{c.desc}</p>
          <div className="metrics">
            {[
              [c.raised + " of " + c.goal, "raised"],
              [c.released, "released to the creator"],
              [c.remaining, "not released"],
            ].map(([v, k]) => (
              <div key={k}>
                <strong>{v} ETH</strong>
                <span>{k}</span>
              </div>
            ))}
          </div>
          <h2>Milestones</h2>
          <div>
            {c.ms.map((ms, i) => {
              const state = milestoneState(c, i);
              return (
                <article
                  className={"mile " + (i === c.index ? "current" : "")}
                  key={i}
                >
                  <div>
                    <h3>{ms.name}</h3>
                    {ms.deliverable && <small>{ms.deliverable}</small>}
                    <small>
                      Due {time(ms.due)}
                      {c.extended && i >= c.index && c.st !== "Cancelled"
                        ? " · moved later to give the creator time"
                        : ""}
                    </small>
                  </div>
                  <b>
                    {ms.share}%{c.goalMet && ms.amount ? " · " + ms.amount + " ETH" : ""}
                  </b>
                  <Badge active={state === "Voting open"}>{state}</Badge>
                </article>
              );
            })}
          </div>
        </section>
        <aside className="panel">
          <Badge active={c.st === "Voting open" || c.st === "Funding"}>
            {c.st}
          </Badge>
          <h2>{title}</h2>
          {vote ? (
            <>
              <p>
                Backers vote with their pledge: each ETH pledged is one ETH of
                voting weight.
              </p>
              {demo && c.id === 1 && c.index === 1 && (
                <button className="textlink" onClick={() => P(!proof)}>
                  {proof ? "Hide submission" : "View submitted demo"}
                </button>
              )}
              {proof && (
                <div className="inset">
                  <b>Example submission · Working MVP</b>
                  <p>
                    The sample planner groups coursework by due date and tracks
                    completed assignments.
                  </p>
                </div>
              )}
              <p className="meta">
                {c.st === "Voting open"
                  ? "Vote closes " + time(c.close)
                  : "Voting ended " + time(c.close) +
                    ". Anyone can finalize it to apply the result."}
              </p>
              <div className="tally">
                <div className="spread">
                  <span>Approve</span>
                  <b>{c.tally[0]} ETH</b>
                </div>
                <div className="spread">
                  <span>Reject</span>
                  <b>{c.tally[1]} ETH</b>
                </div>
                <div className="spread">
                  <span>Turnout</span>
                  <b>
                    {c.turnout} of {c.quorum} ETH needed
                  </b>
                </div>
                <progress
                  value={Math.min(Number(c.turnout), Number(c.quorum))}
                  max={Number(c.quorum) || 1}
                  aria-label="Turnout towards quorum"
                />
                <small>
                  To pass, at least 30% of the money raised must vote and
                  approvals must outweigh rejections. Low turnout or a tie
                  counts as a rejection.
                </small>
                <p className="inset">
                  {c.st === "Voting open" ? "If the vote ended now: " : "Result: "}
                  <b>{c.passing ? "approved" : "rejected"}</b>
                </p>
              </div>
            </>
          ) : (
            text && <p>{text}</p>
          )}
          {backer && (
            <div className="spread line">
              <span>{vote ? "Your voting weight" : "Your pledge"}</span>
              <b>{c.weight} ETH</b>
            </div>
          )}
          {method === "pledge" && (
            <label>
              Pledge amount (ETH)
              <input
                inputMode="decimal"
                value={amount}
                placeholder="0.05"
                onChange={(e) => A(e.target.value)}
              />
            </label>
          )}
          {err && <p role="alert">{err}</p>}
          {!demo && !wallet ? (
            <button className="black" onClick={connect}>
              Connect wallet
            </button>
          ) : wrong ? (
            <button className="black" onClick={switchNet}>
              Switch network
            </button>
          ) : method || withdraw ? (
            <div className="actions">
              {method && (
                <button
                  className="black"
                  disabled={busy}
                  onClick={() => act(method)}
                >
                  {label}
                </button>
              )}
              {method === "vote" && (
                <button disabled={busy} onClick={() => act("vote", false)}>
                  Reject
                </button>
              )}
              {withdraw && (
                <button
                  className={method ? "" : "black"}
                  disabled={busy}
                  onClick={() => act("withdrawMilestone")}
                >
                  Withdraw {c.pending} ETH
                </button>
              )}
            </div>
          ) : (
            <p className="inset">{note}</p>
          )}
          {withdraw && (
            <small>
              Approved payouts waiting for you: {c.pending} ETH.
            </small>
          )}
          <small>
            {demo
              ? "Demo workspace: you act as both creator and backer, and actions are saved in this browser."
              : "Confirm transactions in your wallet."}
          </small>
          {c.st === "Voting open" && m && (
            <div className="after">
              <h3>After the vote</h3>
              <p>
                <b>If approved</b>{" "}
                {last
                  ? "The creator receives all " + c.remaining + " ETH still held."
                  : (c.goalMet ? m.amount + " ETH (" + m.share + "%)" : m.share + "%") +
                    " is released to the creator straight away. They then have at least " +
                    NEXT_DAYS + " days to submit milestone " + (n + 1) +
                    (c.ms[c.index + 1].due < c.close + NEXT_DAYS * 86400
                      ? ", so its due date moves later."
                      : ".")}
              </p>
              <p>
                <b>If rejected</b>{" "}
                {c.rejections
                  ? "This is the milestone's second rejection, so the campaign is cancelled and backers share the remaining " +
                    c.remaining + " ETH."
                  : "The creator gets at least " + REDO_DAYS +
                    " days to fix and resubmit it. A second rejection cancels the campaign."}
              </p>
            </div>
          )}
        </aside>
      </div>
    </>
  );
}
function validate(f) {
  if (!f.name.trim() || !f.desc.trim())
    return "Enter a campaign name and description.";
  try {
    if (parseEther(f.goal) <= 0n) throw Error();
  } catch {
    return "Enter a positive ETH goal.";
  }
  let previous = dateSeconds(f.deadline);
  // The contract compares against the chain's clock, so the form does too.
  if (!Number.isFinite(previous) || previous <= nowSeconds())
    return "Choose a future funding deadline.";
  for (const m of f.ms) {
    const due = dateSeconds(m.due);
    if (!m.name.trim() || !m.deliverable.trim())
      return "Give every milestone a name and deliverable.";
    if (!Number.isFinite(due) || due <= previous)
      return "Each due date must follow the funding deadline and the preceding milestone.";
    previous = due;
    if (!/^\d+(\.\d{1,2})?$/.test(m.share) || Number(m.share) <= 0)
      return "Use positive payout shares with at most two decimals.";
  }
  if (
    !f.ms.length ||
    f.ms.reduce((s, m) => s + Math.round(Number(m.share) * 100), 0) !== 10000
  )
    return "Allocate exactly 100% across the milestones.";
  if (metadataBytes(f) > MAX_METADATA_BYTES)
    return "The name, description and milestone texts are too long to publish. Shorten them to fit " + MAX_METADATA_BYTES + " bytes.";
  return "";
}
function Create({
  form,
  setForm,
  review,
  demo,
  wallet,
  wrong,
  connect,
  switchNet,
  busy,
  submit,
}) {
  const [err, E] = useState(""),
    [edit, S] = useState(0);
  const set = (field, value) => setForm((f) => ({ ...f, [field]: value })),
    update = (i, k, v) =>
      setForm((f) => ({
        ...f,
        ms: f.ms.map((m, j) => (i === j ? { ...m, [k]: v } : m)),
      }));
  const field = (label, key, type = "text") => (
    <label>
      {label}
      <input
        type={type}
        value={form[key]}
        onChange={(e) => set(key, e.target.value)}
        readOnly={review}
      />
    </label>
  );
  const total =
    Math.round(form.ms.reduce((s, m) => s + (Number(m.share) || 0), 0) * 100) /
    100;
  function advance() {
    const error = validate(form);
    E(error);
    if (error) return;
    if (review) submit();
    else go("create/review");
  }
  return (
    <>
      <h1>{review ? "Review campaign" : "Create campaign"}</h1>
      <p>
        {review
          ? "Check the funding terms and payout schedule before creating your campaign."
          : "Set a funding goal and define what backers will review at each milestone."}
      </p>
      <div className="editor">
        <section className="panel">
          <h2>Campaign details</h2>
          {field("Campaign name", "name")}
          <label>
            Description
            <textarea
              rows="3"
              value={form.desc}
              onChange={(e) => set("desc", e.target.value)}
              readOnly={review}
            />
          </label>
          <small>
            The name, description and milestone texts are published on-chain so
            every backer can read them ({metadataBytes(form)} of{" "}
            {MAX_METADATA_BYTES} bytes used).
          </small>
          {field("Funding goal (ETH)", "goal")}
          {field("Funding deadline (local time)", "deadline", "datetime-local")}
        </section>
        <section className="panel">
          <div className="spread">
            <h2>Milestones</h2>
            <Badge active={total === 100}>{total}% allocated</Badge>
          </div>
          {form.ms.map((m, i) => (
            <div className="entry" key={i}>
              <div className="spread">
                <h3>{m.name || "Milestone " + (i + 1)}</h3>
                {!review && (
                  <button onClick={() => S(edit === i ? -1 : i)}>
                    {edit === i ? "Collapse" : "Edit"}
                  </button>
                )}
              </div>
              {!review && edit === i ? (
                <>
                  {[
                    ["Name", "name"],
                    ["Deliverable", "deliverable"],
                    ["Payout share (%)", "share"],
                    ["Due date (local time)", "due"],
                  ].map(([label, k]) => (
                    <label key={k}>
                      {label}
                      <input
                        type={k === "due" ? "datetime-local" : "text"}
                        value={m[k]}
                        onChange={(e) => update(i, k, e.target.value)}
                      />
                    </label>
                  ))}
                  {form.ms.length > 1 && (
                    <button
                      onClick={() => {
                        set(
                          "ms",
                          form.ms.filter((_, j) => i !== j),
                        );
                        S(-1);
                      }}
                    >
                      Remove milestone
                    </button>
                  )}
                </>
              ) : (
                <p>
                  {m.share || 0}% ·{" "}
                  {m.due ? time(dateSeconds(m.due)) : "Date required"}
                  <br />
                  {m.deliverable}
                </p>
              )}
            </div>
          ))}
          {!review && (
            <button
              onClick={() => {
                S(form.ms.length);
                set("ms", [...form.ms, blankMilestone()]);
              }}
            >
              + Add milestone
            </button>
          )}
        </section>
      </div>
      {err && (
        <p role="alert" className="notice">
          {err}
        </p>
      )}
      <div className="actions">
        {review && (
          <button disabled={busy} onClick={() => go("create")}>
            Edit details
          </button>
        )}
        {review && !demo && (!wallet || wrong) ? (
          <button className="black" onClick={wallet ? switchNet : connect}>
            {wallet ? "Switch network" : "Connect wallet"}
          </button>
        ) : (
          <button className="black" disabled={busy} onClick={advance}>
            {review
              ? demo
                ? "Create demo campaign"
                : "Create campaign"
              : "Review campaign"}
          </button>
        )}
        <small>
          {demo
            ? "Demo workspace · No ETH will be sent."
            : "Creation requires wallet confirmation."}
        </small>
      </div>
    </>
  );
}
createRoot(document.getElementById("root")).render(<App />);
