/** The shelf's name and its owner's first name, set in .env.local. Both are safe to show publicly. */
export const SITE_NAME = process.env.NEXT_PUBLIC_SHELF_NAME || "Virtual Bookshelf";
export const OWNER_NAME = process.env.NEXT_PUBLIC_OWNER_NAME || "";
