// The campaign: seven goals, each built around one idea, plus optional badges.

const MISSIONS = [
    {
        id: 'first', concept: 'facing', reward: 30000,
        title: { kid: 'Catch some sun', pro: 'First array' },
        goal: 'Build solar panels on a roof or in the field',
        kid: 'Tap Build, then pick a spot. Bright yellow spots get the most sunshine in a year!',
        pro: 'The Build map shows modelled annual yield per kW for every surface, shade included.',
        progress: s => [s.solarCapacity, 5, 'kW'],
        quiz: { q: 'A panel makes 4 kW for 3 hours. How much energy is that?', a: ['7 kWh', '12 kWh', '4 kWh'], right: 1,
            why: 'Energy is power times time: 4 kW × 3 h = 12 kWh.' }
    },
    {
        id: 'day', concept: 'shade', reward: 45000,
        title: { kid: 'A big sunny day', pro: 'Scale the fleet' },
        goal: 'Make 100 kWh of solar in one day',
        kid: 'Add more panels, then let the day play. Watch the yellow hill grow on the chart!',
        pro: 'About 30 kW DC does it in spring. Compare yield per kW and cost per kW: field plots and flat roofs are cheaper than small pitched roofs.',
        progress: s => [Math.max(s.today.solar, s.missions.data.bestSolar || 0), 100, 'kWh'],
        quiz: { q: 'Why can a cool, bright day beat a hot, bright day?', a: ['Cold sun is stronger', 'Panels lose power when hot', 'People use less in the cold'], right: 1,
            why: 'Silicon cells lose about a third of a percent of their power for every degree above 25 °C.' }
    },
    {
        id: 'evening', concept: 'peak', reward: 60000,
        title: { kid: 'Dinner by battery', pro: 'Shift the evening peak' },
        goal: 'Cover half of the evening peak without the big grid',
        kid: 'The sun sets right when everyone gets home. Build a battery to save lunchtime sun for dinner.',
        pro: 'Serve at least 50% of load inside the peak window from solar and storage. The strategy and reserve settings both matter.',
        progress: s => [Math.max(s.missions.data.bestPeak || 0, Missions.peakShareNow(s)) * 100, 50, '%'],
        quiz: { q: 'What is special about 6 in the evening on most grids?', a: ['Demand rises as solar fades', 'Panels work best', 'Power is free'], right: 0,
            why: 'Demand climbs just as the sun sets. Drawn as a chart, that shape is nicknamed the duck curve.' }
    },
    {
        id: 'storm', concept: 'island', reward: 90000,
        title: { kid: 'Keep the lights on', pro: 'Ride through an outage' },
        goal: s => s.siteId === 'cpt' ? 'Keep every connected building powered through a blackout' : 'Keep the clinic powered through the whole outage',
        kid: 'Trouble is coming! Fill your batteries first and decide who gets power first.',
        pro: 'Size storage to the critical load, switch the strategy to Storm ready, and set outage priorities. The forecast card shows energy needed against energy stored.',
        begin: s => { s.stormDays.push(s.day + 2); delete s.plans[s.day + 2]; },
        progress: s => [s.missions.data.stormOk ? 1 : 0, 1, ''],
        quiz: { q: 'The grid is down and it is sunny. Why do solar-only homes go dark?', a: ['Panels need grid power to see', 'Their inverters must switch off for safety', 'The panels break'], right: 1,
            why: 'Without a battery inverter to form a safe island, solar must disconnect so it cannot shock crews repairing the lines.' }
    },
    {
        id: 'grow', concept: 'critical', reward: 130000,
        title: { kid: 'Everybody join in', pro: 'Grow the membership' },
        goal: 'Connect 9 buildings, including the school',
        kid: 'Tap a building with a plug sign to invite it. More members means more money for panels!',
        pro: 'Daytime loads such as the school line up with solar and lift self-consumption without storage.',
        progress: s => [Math.min(s.connectedCount, s.buildings.find(b => b.id === 'school').connected ? 99 : 8), 9, ''],
        quiz: { q: 'Which new member uses solar best without a battery?', a: ['A school, busy at noon', 'A home, busy at night', 'Street lights'], right: 0,
            why: 'A load that peaks while the sun is up can use the power directly, with nothing lost in storage.' }
    },
    {
        id: 'clean', concept: 'flex', reward: 160000,
        title: { kid: 'Mostly sunshine', pro: 'Two-thirds local' },
        goal: 'Run the town on 65% local solar for a month',
        kid: 'Move jobs that can wait into the sunshine. Try the Sunny hours button in Control!',
        pro: 'Self-sufficiency counts direct solar plus storage discharge over load. Shifting flexible demand is cheaper than more kWh.',
        progress: s => [(s.missions.data.bestClean || 0) * 100, 65, '%'],
        quiz: { q: 'What is usually the cheapest way to use more of your own solar?', a: ['Buy a bigger battery', 'Run flexible jobs at midday', 'Turn panels off'], right: 1,
            why: 'Shifting car charging and water heating costs almost nothing and wastes nothing.' }
    },
    {
        id: 'zero', concept: 'seasons', reward: 200000,
        title: { kid: 'A whole year of sun', pro: 'Net-zero year' },
        goal: 'Over 12 months, make as much solar as the town uses, with 10 or more buildings',
        kid: 'Summer has extra sun and winter has less. Can the whole year add up to 100%?',
        pro: 'Annual generation over annual load, trailing 12 months. Watch curtailment, soiling and the winter gap.',
        progress: s => {
            const r = s.recent(12);
            return [s.connectedCount >= 10 && r.months >= 12 ? r.balance * 100 : Math.min(99, r.balance * 100 * Math.min(1, r.months / 12)), 100, '%'];
        },
        quiz: { q: 'A net-zero town still imports power on winter nights. How?', a: ['It cheats', 'Summer exports balance winter imports', 'Batteries last all year'], right: 1,
            why: 'Net zero is a yearly balance. Running with no grid at all takes far more storage.' }
    }
];

const BADGES = {
    aim: { title: 'Sharp shooter', text: 'Build an array with 97% or more solar access', icon: 'compass' },
    offgrid: { title: 'Look, no grid', text: 'Go a full day without importing any power', icon: 'island' },
    hero: { title: 'Lights stayed on', text: 'Power every connected building through an outage', icon: 'heart' },
    duck: { title: 'Duck tamer', text: 'Import nothing during the evening peak', icon: 'wave' },
    follow: { title: 'Sunflower', text: 'Build 50 kW of sun trackers', icon: 'track' },
    clean: { title: 'Ten tonnes', text: 'Avoid 10 tonnes of CO₂', icon: 'leaf' },
    payback: { title: 'Money sense', text: 'Reach a payback under 10 years', icon: 'coin' }
};

const Missions = {
    current(sim) { return sim.sandbox ? null : MISSIONS[sim.missions.index] || null; },

    goalText(sim, m) { return typeof m.goal === 'function' ? m.goal(sim) : m.goal; },

    // Share of the evening peak met locally, counted only once the window has closed.
    peakShareNow(s) {
        return s.hour >= s.site.tariff.peakTo && s.today.peakLoad > 0 ? s.today.peakLocal / s.today.peakLoad : 0;
    },

    afterStep(sim) {
        const d = sim.missions.data;
        d.bestSolar = Math.max(d.bestSolar || 0, sim.today.solar);
        d.bestPeak = Math.max(d.bestPeak || 0, Missions.peakShareNow(sim));
        Missions.check(sim);
        if (sim.arrays.filter(a => a.design.mount === 'tracker').reduce((s, a) => s + a.kw, 0) >= 50) Missions.badge(sim, 'follow');
        if (sim.arrays.some(a => a.access >= 0.97)) Missions.badge(sim, 'aim');
    },

    afterDay(sim, month) {
        const d = sim.missions.data;
        const imported = sim.today.gridToLoad + sim.today.gridToBattery;
        d.bestClean = Math.max(d.bestClean || 0, month.load ? (month.solarToLoad + month.batteryToLoad) / month.load : 0);
        d.co2 = (d.co2 || 0) + month.co2;
        if (sim.today.load > 0 && imported < 0.5 && !sim.today.outageHours) Missions.badge(sim, 'offgrid');
        if (sim.today.peakLoad > 0 && sim.today.peakLocal > sim.today.peakLoad * 0.995) Missions.badge(sim, 'duck');
        if (d.co2 > 10000) Missions.badge(sim, 'clean');
        const r = sim.recent(12);
        if (!sim.sandbox && r.months >= 6 && r.payback && r.payback < 10) Missions.badge(sim, 'payback');
        const m = Missions.current(sim);
        if (m && m.id === 'evening' && d.bestPeak < 0.5) sim.learn('demand');
        Missions.check(sim);
    },

    afterOutage(sim) {
        const st = sim.outageStats;
        if (st.anyDark < 0.05) Missions.badge(sim, 'hero');
        const m = Missions.current(sim);
        if (!m || m.id !== 'storm') return;
        const bad = sim.siteId === 'cpt' ? st.anyDark : st.criticalDark;
        if (bad < 0.05) sim.missions.data.stormOk = true;
        else {
            sim.stormDays.push(sim.day + 2);
            delete sim.plans[sim.day + 2];
            sim.emit('stormRetry', { hours: bad });
        }
        Missions.check(sim);
    },

    badge(sim, id) {
        if (sim.badges.includes(id)) return;
        sim.badges.push(id);
        sim.emit('badge', { id });
    },

    check(sim) {
        const m = Missions.current(sim);
        if (!m) return;
        const [v, target] = m.progress(sim);
        if (v < target - 1e-9) return;
        sim.missions.index++;
        sim.missions.done.push(m.id);
        const reward = Math.round(m.reward * (sim.site.grant || 1));
        sim.money += reward;
        sim.learn(m.concept);
        const next = Missions.current(sim);
        if (next && next.begin) next.begin(sim);
        sim.emit('mission', { done: m, next, reward });
        // The next goal may already be met.
        Missions.check(sim);
    }
};

Object.assign(window, { MISSIONS, BADGES, Missions });
