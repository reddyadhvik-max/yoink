// Prints what is free now. Claims nothing.
import { settings } from './db.js';
import { findOffers } from './sources.js';

const { offers, errors } = await findOffers(settings().country);
console.table(offers.map(o => ({ store: o.store, title: o.title, how: o.mode, ends: o.ends?.slice(0, 16) })));
if (Object.keys(errors).length) console.error('Feeds that failed:', errors);
