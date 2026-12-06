# ha-home-cards

Six small, dependency-free Lovelace cards for Home Assistant, built with Lit. They use the
theme's own colours, so they follow light/dark mode and any Material-style theme.

<p>
  <img src="https://raw.githubusercontent.com/alessandrorebosio/ha-home-cards/main/docs/images/power-flow.png" alt="Power flow card" width="49%">
  <img src="https://raw.githubusercontent.com/alessandrorebosio/ha-home-cards/main/docs/images/buttons.png" alt="Button and chips cards" width="49%">
</p>

| Card | Type | What it shows |
|---|---|---|
| Water level | `custom:home-water-level-card` | Wells and tanks drawn as vessels that fill up, with alert thresholds |
| Shutters | `custom:home-shutter-card` | Windows/doors with shutters drawn open or closed, open/close buttons, whole-house actions |
| Hydraulic | `custom:home-hydraulic-card` | Heat pump → buffer → supply → heating circuits, with live flow, ΔT and heat |
| Power flow | `custom:home-power-flow-card` | Solar, grid, home and optional battery with animated flows, plus a ranked list of consumers |
| Button | `custom:home-button-card` | Any entity as a Material tile: toggle, brightness, climate −/+, cover, lock, media (replaces Mushroom) |
| Chips | `custom:home-chips-card` | A row of small state/action chips (replaces Mushroom chips) |

## Develop

```bash
npm install
npm run dev     # preview at http://localhost:5173 with fake data (demo/demo.ts)
npm run build   # → dist/ha-home-cards.js
```

## Install in Home Assistant

**Marketplace:** *Marketplace → Add from link* → `https://github.com/alessandrorebosio/ha-home-cards`,
type *Dashboard*, then install. Updates arrive like any other card.

**By hand:**

1. Copy `dist/ha-home-cards.js` to `<config>/www/home-cards/ha-home-cards.js`.
2. *Settings → Dashboards → ⋮ → Resources → Add*: URL `/local/home-cards/ha-home-cards.js?v=0.2.12`, type *JavaScript module*.
   Bump `?v=` after every update so browsers reload it.

## Configuration

Every card has a visual editor: add it from the dashboard with **Add card → Home Cards**, or open an existing one with **Edit**. All the options below are there as fields; YAML is optional.

### Water level

<img src="https://raw.githubusercontent.com/alessandrorebosio/ha-home-cards/main/docs/images/water-level.png" alt="Water level card" width="560">


```yaml
type: custom:home-water-level-card
title: Wells
entities:
  - entity: sensor.garage_well
    name: Garage
    max: 2500          # required, same unit as the sensor
    min: 0
    alert_above: 1200  # red at or above (e.g. flooding)
    warning_above: 1000
  - entity: sensor.water_tank_level
    name: Tank
    max: 1900
    alert_below: 300   # red at or below (e.g. running dry)
```

### Shutters

<img src="https://raw.githubusercontent.com/alessandrorebosio/ha-home-cards/main/docs/images/shutters.png" alt="Shutter card" width="560">


Shutters driven by push-button channels (a short pulse on "open" or "close")
need no helper: without `state`, the card shows the last command, read from
which of the two channels changed last. You can still point `state` at an
`input_boolean` (kept in step with each command) or at a real contact sensor
(`binary_sensor`, `on` = open), which is used as-is.

```yaml
type: custom:home-shutter-card
title: Shutters
all_open: scene.open_shutters
all_partial: scene.apri_scuretti_parziale
all_close: scene.chiudi_scuretti
shutters:
  - name: Sea side
    open: scene.apri_scuretto_mare     # scene, script, button, switch...
    close: scene.chiudi_scuretto_mare
    state: input_boolean.scuretto_mare
  - name: Living door
    door: true
    open: scene.apri_portafinestra
    close: scene.chiudi_portafinestra
```

### Hydraulic

<img src="https://raw.githubusercontent.com/alessandrorebosio/ha-home-cards/main/docs/images/hydraulic.png" alt="Hydraulic card" width="560">


```yaml
type: custom:home-hydraulic-card
title: Heating
max_flow: 25   # l/min treated as full speed for the animation
source:
  name: Heat pump
  temperature: sensor.altherma_climatecontrol_leaving_water_temperature
  outdoor: sensor.altherma_climatecontrol_outdoor_temperature
buffer:
  name: Puffer
  top: sensor.garage_hvac_controller_temp_puffer_high
  bottom: sensor.garage_hvac_controller_temp_puffer_low
supply: sensor.garage_hvac_controller_temp_leaving_water
circuits:
  - name: Panels
    icon: mdi:radiator
    flow: sensor.garage_hvac_controller_radiant_panels
    return_temperature: sensor.garage_hvac_controller_temp_panels
    power: sensor.panels_power
```

### Power flow

<p>
  <img src="https://raw.githubusercontent.com/alessandrorebosio/ha-home-cards/main/docs/images/power-flow.png" alt="Power flow card" width="49%">
  <img src="https://raw.githubusercontent.com/alessandrorebosio/ha-home-cards/main/docs/images/power-flow-battery.png" alt="Power flow card with a battery" width="49%">
</p>


Every node accepts a plain entity id or an object with `name` and `icon`.
`grid` and `battery` take one signed sensor (`invert: true` flips the sign) or two
unsigned ones. Values in W, kW or MW are converted.

* Grid signed sensor: positive = import, negative = export.
* Battery signed sensor: positive = discharging, negative = charging.
* Without `grid` the card computes it from `home` (right when the main meter
  measures the house load). Without `home`, the house load is computed from the sources.
* `solar.to: grid` is for a plant with its own grid connection: all solar is drawn
  going to the grid, the house is fed by the grid only, and the grid/home sensor
  measures just what the house draws.

```yaml
# Solar + grid, main meter on the house load
type: custom:home-power-flow-card
title: Energy
solar: sensor.zs2es010p22212_generating_power
home: sensor.grid_total_power
max_consumers: 8
consumers:
  - entity: sensor.heat_pump_total_power
    name: Heat pump
    icon: mdi:heat-pump-outline
```

```yaml
# Solar on its own connection, feeding the grid only
type: custom:home-power-flow-card
solar:
  entity: sensor.pv_power
  to: grid
home: sensor.house_power
```

```yaml
# Solar + grid + home battery
type: custom:home-power-flow-card
solar: sensor.pv_power
grid:
  import: sensor.grid_import_power
  export: sensor.grid_export_power
battery:
  entity: sensor.battery_power   # + discharge / - charge
  soc: sensor.battery_soc
show_self_sufficiency: true
threshold: 10   # W below which a line is drawn idle
```

### Button

<img src="https://raw.githubusercontent.com/alessandrorebosio/ha-home-cards/main/docs/images/buttons.png" alt="Button and chips cards" width="560">


Tap does what the domain suggests (toggle lights/switches/fans, run scenes and
scripts, otherwise more-info); hold opens more-info. Controls appear when they
make sense: brightness for dimmable lights (always shown, half a row so two lights share it), −/+ for climate, open/stop/close
for covers, play/volume for media, a slider for `number`/`input_number`.

```yaml
type: custom:home-button-card
entity: light.soggiorno
name: Living room        # optional
icon: mdi:sofa           # optional
color: amber             # theme name or CSS colour; lights use their own colour
layout: horizontal       # or vertical (square tile, no controls)
secondary: state         # state | last-changed | none | any text
attribute: current_temperature   # optional, shown instead of the state
controls: true
slider: always           # lights/fans: always (default) | when_on | never
tap_action: toggle       # toggle | more-info | run | none | {service, data, target}
hold_action: more-info
confirmation: "Turn off heavy loads?"   # optional: ask before the tap action (true = generic question)
confirm_label: Turn off
```

Action-only tile:

```yaml
type: custom:home-button-card
name: All lights off
icon: mdi:lightbulb-group-off
tap_action:
  service: light.turn_off
  target: { entity_id: all }
```

### Chips

```yaml
type: custom:home-chips-card
alignment: center     # start | center | end | justify
chips:
  - entity: weather.home
  - entity: person.ale
    content: ""       # icon only
  - entity: sensor.outdoor_temperature
  - entity: scene.chiudi_scuretti    # tap runs it
  - icon: mdi:lightbulb-group-off
    content: All off
    tap_action: { service: light.turn_off, target: { entity_id: all } }
```

## License

MIT
