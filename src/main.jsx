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
  metaKey,
  metadataHash,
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
} from "./data";
import "./style.css";

const preview = { net: "demo", address: "" };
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
      stored("tf:examples", examples()),
    ),
    [live, setLive] = useState([]),
    [loading, setLoading] = useState(false),
    [rev, refresh] = useState(0);
  const [form, setForm] = useState(() => stored("tf:draft", blankForm())),
    [dataErr, setDataErr] = useState(""),
    [filter, setFilter] = useState("All campaigns");
  const lock = useRef(false),
    demo = cfg.net === "demo",
    items = demo ? samples : live;
  useEffect(() => {
    const fn = () => {
      setPath(route());
      window.scrollTo(0, 0);
      if (!lock.current) setNotice("");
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
    localStorage.setItem("tf:examples", JSON.stringify(samples));
  }, [samples]);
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
      onSuccess?.(receipt);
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
                      ["Funding ended", "Cancelled", "Completed"].includes(
                        c.st,
                      )),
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
                    ["Funding ended", "Cancelled", "Completed"].includes(c.st)),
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
                    ms: form.ms,
                    st: "Funding",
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
                    localStorage.setItem(
                      metaKey(cfg, metadataHash(form)),
                      JSON.stringify(form),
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
        </footer>
      </main>
      {setup && <Setup cfg={cfg} close={() => setSetup(false)} apply={apply} />}
    </>
  );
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
        <p className="meta">
          {c.st === "Funding ended"
            ? "Goal missed · Refunds available"
            : c.st === "Funding"
              ? until(c.deadline)
              : c.st === "Voting open"
                ? "Milestone " + (c.index + 1) + " · " + until(c.close)
                : c.st}
        </p>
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
function Details({ c, demo, wallet, wrong, connect, switchNet, busy, run }) {
  const [amount, A] = useState(""),
    [err, E] = useState(""),
    [proof, P] = useState(false);
  const [method, label] = actionFor(c, wallet),
    m = c.ms[c.index],
    vote = c.st === "Voting open";
  function act(yes = true) {
    let value = 0n;
    try {
      if (method === "pledge") {
        value = parseEther(amount);
        if (value <= 0n) throw Error();
      }
    } catch {
      E("Enter a positive ETH amount with up to 18 decimal places.");
      return;
    }
    E("");
    const args =
      method === "vote"
        ? [c.id, yes]
        : method === "pledge"
          ? [c.id, { value }]
          : [c.id];
    run(
      method,
      args,
      (rows) =>
        rows.map((row) => {
          if (row.id !== c.id) return row;
          if (method === "vote") {
            const t = [...row.tally],
              i = yes ? 0 : 1;
            t[i] = formatEther(parseEther(t[i]) + parseEther(row.weight));
            return { ...row, voted: true, tally: t };
          }
          if (method === "pledge")
            return {
              ...row,
              weight: formatEther(parseEther(row.weight) + value),
              raised: formatEther(parseEther(row.raised) + value),
              remaining: formatEther(parseEther(row.remaining) + value),
            };
          if (method === "claimRefund")
            return {
              ...row,
              remaining: formatEther(
                parseEther(row.remaining) - parseEther(row.weight),
              ),
              weight: "0",
              claimed: true,
            };
          return row;
        }),
      () => A(""),
    );
  }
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
              [c.raised, "raised"],
              [c.released, "released"],
              [
                c.remaining,
                ["Funding ended", "Cancelled"].includes(c.st) && !demo
                  ? "before refunds"
                  : "in escrow",
              ],
            ].map(([v, k]) => (
              <div key={k}>
                <strong>{v} ETH</strong>
                <span>{k}</span>
              </div>
            ))}
          </div>
          <h2>Milestones</h2>
          <div>
            {c.ms.map((m, i) => (
              <article
                className={"mile " + (i === c.index ? "current" : "")}
                key={i}
              >
                <div>
                  <h3>{m.name}</h3>
                  {m.deliverable && <small>{m.deliverable}</small>}
                </div>
                <b>{m.share}% share</b>
                <Badge active={i === c.index && vote}>
                  {i < c.index
                    ? "Paid"
                    : i === c.index && vote
                      ? "Voting open"
                      : i === c.index && c.st === "Payout ready"
                        ? "Approved"
                        : "Upcoming"}
                </Badge>
              </article>
            ))}
          </div>
        </section>
        <aside className="panel">
          <Badge active={vote || c.st === "Funding"}>{c.st}</Badge>
          <h2>{vote ? "Vote on " + m.name : label || "Campaign status"}</h2>
          {vote && (
            <>
              <p>Review the deliverable before casting your vote.</p>
              {demo && c.id === 1 && (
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
              <p className="meta">Vote closes {time(c.close)}</p>
              <div className="spread line">
                <span>Your voting weight</span>
                <b>{c.weight} ETH</b>
              </div>
            </>
          )}
          {c.st === "Funding" && (
            <>
              <p>Back this project before {time(c.deadline)}.</p>
              <label>
                Pledge amount (ETH)
                <input
                  inputMode="decimal"
                  value={amount}
                  placeholder="0.05"
                  onChange={(e) => A(e.target.value)}
                />
              </label>
            </>
          )}
          {!vote && c.st !== "Funding" && (
            <p>
              {c.st === "Funding ended"
                ? "The goal was missed. Backers can claim their contribution."
                : c.st === "Cancelled"
                  ? "Backers can claim their share of unreleased funds."
                  : c.st === "In progress"
                    ? "The creator can submit the next milestone for review."
                    : c.st === "Payout ready"
                      ? "The creator can withdraw the approved payout."
                      : c.st === "Awaiting settlement"
                        ? "The funding deadline has passed. Settle the outcome to continue."
                        : c.st === "Vote closed"
                          ? "Finalize the vote to determine the outcome."
                          : c.st === "Overdue"
                            ? "The milestone deadline passed without an open vote or approval."
                            : "All milestone payouts are complete."}
            </p>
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
          ) : method ? (
            <div className="actions">
              <button className="black" disabled={busy} onClick={() => act()}>
                {label}
              </button>
              {method === "vote" && (
                <button disabled={busy} onClick={() => act(false)}>
                  Reject
                </button>
              )}
            </div>
          ) : (
            <p className="inset">
              {c.voted
                ? "Your vote is recorded."
                : c.claimed
                  ? "Refund claimed."
                  : "No action available for this account."}
            </p>
          )}
          <small>
            {demo
              ? "Demo actions are saved in this browser."
              : "Confirm transactions in your wallet."}
          </small>
          {vote && (
            <div className="after">
              <h3>After the vote</h3>
              <p>
                <b>If approved</b> The creator can claim this milestone’s payout
                after finalization.
              </p>
              <p>
                <b>If rejected</b>{" "}
                {c.rejections
                  ? "The campaign is cancelled and backers can claim remaining funds."
                  : "The payout stays locked. The creator can resubmit before the due date."}
              </p>
              <small>
                Approve {c.tally[0]} ETH · Reject {c.tally[1]} ETH
              </small>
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
  if (!Number.isFinite(previous) || previous <= Date.now() / 1000)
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
