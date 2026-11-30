# Milestone 4 — Water-engineering design intelligence

## Scope

Milestone 4 turns the water-specific CAD model into a preliminary engineering design assistant. The first implementation adds four transparent, unit-explicit calculations:

1. **Demand assessment** — domestic demand from population and per-capita allowance; non-domestic demand; gross average demand after an NRW allowance; peak-day and peak-hour demand from explicit user-entered factors.
2. **Pipe diameter screening** — calculate velocity and Hazen-Williams headloss for each user-supplied nominal/internal diameter pair; recommend the smallest supplied internal bore that satisfies both velocity and headloss limits.
3. **Pump power** — calculate hydraulic power and estimated shaft input power from flow, total dynamic head, specific gravity and efficiency.
4. **Storage sizing** — calculate operating volume from demand and autonomy, add an explicit reserve, and convert to gross capacity using a dead-storage allowance.

## Engineering assumptions and safeguards

- All flow, length, head, diameter and volume inputs are labelled with units. Calculations use SI internally.
- The pipe selector requires actual internal diameters supplied by the engineer. Nominal diameter is never silently treated as internal bore. The sample schedule in the UI is illustrative and must be replaced with manufacturer data.
- Hazen-Williams is used only for the pipe-screening calculation with a user-supplied C value. It is not a replacement for the connected-network EPANET simulation, transient analysis, or a full friction/minor-loss design review.
- Demand factors, NRW, storage autonomy, reserve, pump efficiency and specific gravity remain explicit inputs; the tool does not invent project criteria.
- A candidate is not recommended unless it meets both the configured velocity range and headloss-gradient limit. If none pass, the tool reports that no supplied candidate passes rather than choosing an unsafe size.
- Pump shaft power is a calculated estimate, not a motor selection. Final selection requires a manufacturer pump curve, duty-point check, NPSH review, operating range and motor/service-factor review.
- Tank gross capacity is a preliminary volume calculation. Final tank geometry, compartmentation, fire reserve, structural design, turnover, water quality and operating controls require project-specific review.

## Verification

- Unit tests cover demand conversion and peaking, pipe candidate screening, no-fit behavior, pump power, tank storage and invalid inputs.
- Browser acceptance tests exercise all four calculations through the AquaCAD design-assistant panel.
- Typecheck, unit tests, production build and browser workflows must pass on the same latest commit before this milestone is accepted.

This milestone adds design-support calculations; it does not certify a design or replace the EPANET hydraulic engine and independent engineering review.
