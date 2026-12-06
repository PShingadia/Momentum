/* Momentum tests · fakes.js: a stand-in for Supabase (sign-in and the `docs` table) with made-up data, so the tests
   never touch a real account or the network. Every save the app sends is recorded in window.__cloud for checks. */
'use strict';

/* Made-up data for one person: a weigh-in most days and three meals a day from 1 Oct 2025 to `today`
   (today only has breakfast so far). Numbers wobble a little so averages and gaps aren't round. */
function seedRows(goalType, today) {
  const rows = [],
    start = new Date('2025-10-01T12:00:00Z'),
    end = new Date(today + 'T12:00:00Z');
  rows.push({
    col: 'goals',
    id: 'current',
    data: {
      goalType,
      name: 'Test',
      units: 'kg',
      currentWeight: 71,
      targetWeight: 75,
      startWeight: 71,
      height: 185,
      heightUnit: 'cm',
      waistUnit: 'cm',
      age: 40,
      sex: 'male',
      targetCalories: 2700,
      targetProtein: 165,
      targetCarbs: 300,
      targetFat: 75,
      weeklyExerciseGoal: 4,
      eatBack: 0,
      coachLimit: 10
    }
  });
  // two saved meals: one that logs itself every day since 1 Nov, and one to log by hand
  const all = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
  rows.push({
    col: 'meals',
    id: 'usual-breakfast',
    data: {
      name: 'Usual breakfast',
      auto: {days: all, start: '2026-11-01'},
      createdAt: '2026-11-01T08:00:00Z',
      items: [
        {meal: 'preworkout', description: 'Egg whites (12)', calories: 192, protein: 45, carbs: 1, fat: 1},
        {meal: 'postworkout', description: 'Chicken breast fillet', calories: 162, protein: 34, carbs: 0, fat: 4}
      ]
    }
  });
  rows.push({
    col: 'meals',
    id: 'sunday-roast',
    data: {
      name: 'Sunday roast',
      auto: null,
      createdAt: '2026-11-01T08:00:00Z',
      items: [
        {meal: 'dinner', description: 'Roast chicken', calories: 500, protein: 45, carbs: 10, fat: 30},
        {meal: 'dinner', description: 'Roast potatoes', calories: 300, protein: 5, carbs: 45, fat: 12}
      ]
    }
  });
  for (let i = 0, d = new Date(start); d <= end; i++, d = new Date(d.getTime() + 864e5)) {
    const iso = d.toISOString().slice(0, 10),
      k = 1 + Math.sin(i * 1.7) * 0.12;
    if (i % 3 !== 2)
      rows.push({
        col: 'weighins',
        id: iso,
        data: {
          date: iso,
          weightKg: +(69 + i / 200 + Math.sin(i) / 2).toFixed(1),
          bodyFatPct: i % 4 ? +(10 + Math.cos(i) / 2).toFixed(1) : 0,
          visceralFat: i % 4 ? 6 : 0,
          skeletalMusclePct: i % 4 ? 50.7 : 0,
          restingHr: 58 + (i % 5),
          waistCm: i % 7 === 0 ? 78.5 : 0
        }
      });
    const meals = [
      ['breakfast', 700, 60, 80, 15],
      ['lunch', 800, 45, 110, 25],
      ['dinner', 900, 70, 95, 30]
    ];
    (iso === today ? meals.slice(0, 1) : meals).forEach(([meal, c, p, cc, f], j) =>
      rows.push({
        col: 'food',
        id: `s${i}_${j}`,
        data: {
          date: iso,
          meal,
          description: meal[0].toUpperCase() + meal.slice(1) + ' plate',
          calories: Math.round(c * k),
          protein: Math.round(p * k * 1.1),
          carbs: Math.round(cc * k * 0.9),
          fat: Math.round(f * k),
          loggedAt: iso + 'T08:00:00Z'
        }
      })
    );
  }
  // today, a snack with a long name, so Food Insights has to shorten it
  rows.push({
    col: 'food',
    id: 'long-name',
    data: {
      date: today,
      meal: 'snack',
      description: 'Pepperoni, red onion & jalapeño thin-crust stonebaked pizza (half) - estimate',
      calories: 450,
      protein: 18,
      carbs: 50,
      fat: 20,
      loggedAt: today + 'T10:00:00Z'
    }
  });
  return rows;
}

/* The page side: replaces the supabase-js library before the app loads. The coach function answers with
   window.__coachReply (a test can set it), and every request to it is kept in window.__cloud.coach. Every call to
   the cloud is counted in window.__cloud.calls (the battery test checks the app doesn't keep polling). */
function fakeSupabase(rows) {
  window.__cloud = {upserts: [], deletes: [], coach: [], calls: 0};
  const ok = r => Promise.resolve(Object.assign({error: null}, r));
  const q = {
    select: () => q,
    order: () => q,
    range: () => ok({data: rows}),
    upsert: u => {
      window.__cloud.upserts.push(...u);
      return ok({});
    },
    delete: () => ({
      match: m => {
        window.__cloud.deletes.push(m);
        return ok({});
      }
    })
  };
  window.supabase = {
    createClient: () => ({
      auth: {
        onAuthStateChange() {},
        getSession: () => ok({data: {session: {user: {id: 'test-user', email: 'test@example.com'}}}}),
        signOut: () => ok({}),
        resetPasswordForEmail: () => ok({})
      },
      from: () => {
        window.__cloud.calls++;
        return q;
      },
      functions: {
        invoke: (name, {body}) => {
          window.__cloud.calls++;
          window.__cloud.coach.push(body);
          return ok({
            data: window.__coachReply || {
              kind: 'message',
              text: 'Stand-in coach reply.',
              actions: [],
              used: 1,
              limit: 10
            }
          });
        }
      }
    })
  };
}

async function useFakes(page, {goalType = 'recomp', today}) {
  const rows = seedRows(goalType, today);
  await page.route(/supabase-js/, r =>
    r.fulfill({contentType: 'text/javascript', body: `(${fakeSupabase.toString()})(${JSON.stringify(rows)});`})
  );
  await page.route(/fonts\.googleapis|fonts\.gstatic|openfoodfacts|cdn\.jsdelivr/, r =>
    /supabase-js/.test(r.request().url()) ? r.fallback() : r.abort()
  );
  return rows;
}

module.exports = {useFakes, seedRows};
