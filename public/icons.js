const paths = {
 hall:'<path d="m3 10 9-7 9 7M5 10h14v11H5zM9 21v-6a3 3 0 0 1 6 0v6"/>',
 cards:'<rect x="8" y="4" width="12" height="16" rx="2"/><path d="m5 7-3 1 3 14 10-2M14 8l2.3 4-2.3 4-2.3-4z"/>',
 book:'<path d="M3 4q5-1 9 2 4-3 9-2v14q-5-1-9 2-4-3-9-2zM12 6v14"/>',
 globe:'<circle cx="12" cy="12" r="8.6"/><path d="M3.7 12h16.6M12 3.4c-5 4.4-5 12.8 0 17.2 5-4.4 5-12.8 0-17.2z"/>',
 full:'<path d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5"/>',
 collapse:'<path d="M4 9h5V4m11 5h-5V4M9 20v-5H4m11 5v-5h5"/>',
 down:'<path d="m6 9 6 6 6-6"/>',
 prev:'<path d="m14.5 5-7 7 7 7"/>', next:'<path d="m9.5 5 7 7-7 7"/>',
 plus:'<path d="M12 5v14M5 12h14"/>', door:'<path d="M13 4h6v16h-6M4 12h10m-4-4 4 4-4 4"/>',
 people:'<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2M16 5a3 3 0 0 1 0 6m2 3a5 5 0 0 1 3 5"/>',
 mask:'<path d="m3 6 9 2 9-2-1 7c-1 6-5 7-8 3-3 4-7 3-8-3zM6.5 11l3 1m5 0 3-1"/>',
 signal:'<path d="M4 18v-3m5 3v-6m5 6V9m5 9V5"/>',
 sword:'<path d="m15 4 5-1-1 5L9 18l-3-3zM4 13l7 7M3 21l4-4"/>',
 shield:'<path d="m12 3 8 3v6c0 4-3 7-8 10-5-3-8-6-8-10V6zM12 7v10m-4-7h8"/>',
 flame:'<path d="M12 2c2 6 5 6 4 10 2-1 3-3 3-4 5 10-3 14-7 14S3 18 4 13c.5-3 3-5 5-7-1 4 0 5 1 6 2-3 3-5 2-10z"/>',
 close:'<path d="m6 6 12 12M6 18 18 6"/>',
 team:'<path d="M2 20h20M4 19V7l3 2 3-2v12m4 0V7l3 2 3-2v12M8 7V4m8 3V4"/>',
 check:'<path d="m4 12 5 5 11-11"/>',
 diamond:'<path d="m12 2 7 10-7 10-7-10zM12 7l3 5-3 5-3-5z"/>'
};
export function icon(name,size=20) {
 return '<svg aria-hidden="true" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round">'+(paths[name]||'')+'</svg>';
}
