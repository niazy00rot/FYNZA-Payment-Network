import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import FancyBboxPatch, FancyArrowPatch

NAVY = "#0E1B3D"
PURPLE = "#5B3DF5"
GREEN = "#19C29A"
RED = "#E5484D"
BG = "#F5F7FC"
GREY = "#6B7280"

fig, ax = plt.subplots(figsize=(12.5, 6.6), dpi=200)
fig.patch.set_facecolor("white")
ax.set_xlim(0, 125)
ax.set_ylim(0, 66)
ax.axis("off")


def box(x, y, w, h, title, sub=None, fc="white", ec=NAVY, tc=NAVY, lw=1.6, fs=11.5, sfs=8.6):
    p = FancyBboxPatch((x, y), w, h, boxstyle="round,pad=0.6,rounding_size=1.6",
                       linewidth=lw, edgecolor=ec, facecolor=fc, zorder=2)
    ax.add_patch(p)
    if sub:
        ax.text(x + w / 2, y + h * 0.62, title, ha="center", va="center",
                fontsize=fs, fontweight="bold", color=tc, zorder=3)
        ax.text(x + w / 2, y + h * 0.26, sub, ha="center", va="center",
                fontsize=sfs, color=tc if tc != NAVY else GREY, zorder=3, linespacing=1.35)
    else:
        ax.text(x + w / 2, y + h / 2, title, ha="center", va="center",
                fontsize=fs, fontweight="bold", color=tc, zorder=3)


def arrow(x1, y1, x2, y2, color=PURPLE, style="-|>", ls="-", lw=1.8, rad=0.0):
    ax.add_patch(FancyArrowPatch((x1, y1), (x2, y2), arrowstyle=style, mutation_scale=14,
                                 linewidth=lw, color=color, linestyle=ls, zorder=1,
                                 connectionstyle=f"arc3,rad={rad}"))


def label(x, y, t, color=GREY, fs=8.4, ha="center"):
    ax.text(x, y, t, ha=ha, va="center", fontsize=fs, color=color, style="italic", zorder=4)


ax.text(1.5, 62.5, "TranSec - instant payment network (deployed topology)",
        fontsize=15, fontweight="bold", color=NAVY)
ax.text(1.5, 59.0, "Every arrow is a real HTTP call in the running system; each service owns its own PostgreSQL database.",
        fontsize=9, color=GREY)

# Customer
box(1.5, 30, 20, 15, "Customer", "React SPA (Vite)\nserved by the central\nserver on port 80", fc=BG)
# Central
box(29, 28, 24, 19, "", None)
ax.text(41, 44.0, "Central server", ha="center", va="center", fontsize=11.5, fontweight="bold", color=NAVY, zorder=3)
ax.text(41, 40.6, "Express + TypeScript API\nsessions, ledger, static SPA host", ha="center", va="center", fontsize=8.6, color=GREY, zorder=3, linespacing=1.35)
# rule chip inside central
ax.add_patch(FancyBboxPatch((30.2, 29.6), 21.6, 4.4, boxstyle="round,pad=0.35,rounding_size=1.1",
                            linewidth=1.4, edgecolor=RED, facecolor="#FDECEC", zorder=4))
ax.text(41, 31.8, "fraudCheck rule  (replaceable)", ha="center", va="center",
        fontsize=8.6, fontweight="bold", color=RED, zorder=5)

# IPN
box(62, 30, 20, 15, "IPN", "Express + TypeScript\nrouting + clearing\nof interbank legs")
# Banks
box(90.5, 43, 30, 13, "Bank A - Nile Bank", "accounts, balances,\npostings")
box(90.5, 18, 30, 13, "Bank B - Horizon Bank", "accounts, balances,\npostings")

# Postgres row
box(29, 8, 24, 11, "PostgreSQL - central", "users, beneficiaries,\nledger, alerts", fc="#EFF2FB", lw=1.2)
box(62, 8, 20, 11, "PostgreSQL - IPN", "transfers,\nsettlements", fc="#EFF2FB", lw=1.2)
box(90.5, 3.0, 30, 10, "PostgreSQL", "bank_a / bank_b", fc="#EFF2FB", lw=1.2)

# arrows
arrow(22.2, 37.5, 28.2, 37.5, color=NAVY)
label(25.2, 39.4, "HTTPS", color=NAVY)
arrow(53.6, 39.0, 61.2, 39.0)
label(57.4, 40.9, "REST + key")
arrow(82.6, 39.5, 89.8, 47.5)
label(86.6, 45.6, "debit / credit")
arrow(82.6, 35.5, 89.8, 25.0)
label(86.6, 29.4, "debit / credit")
arrow(41, 29.2, 41, 19.6, color=GREY, ls="--", lw=1.3)
arrow(72, 29.2, 72, 19.6, color=GREY, ls="--", lw=1.3)
arrow(100, 42.2, 100, 13.4, color=GREY, ls="--", lw=1.3)

# flow note
ax.add_patch(FancyBboxPatch((29, 50), 53, 8.2, boxstyle="round,pad=0.5,rounding_size=1.4",
                            linewidth=1.2, edgecolor=GREEN, facecolor="#E9F9F4", zorder=2))
ax.text(55.5, 56.3, "Transfer journey", ha="center", fontsize=9.6, fontweight="bold", color="#0B7A60")
ax.text(55.5, 52.7, "1 validate  >  2 fraudCheck  >  3 reserve funds  >  4 IPN clears  >  5 both banks post  >  6 receipt",
        ha="center", fontsize=8.4, color="#0B7A60")

plt.tight_layout()
plt.savefig("/downloads/transec-submission/assets/architecture.png", bbox_inches="tight", facecolor="white")
print("saved")
