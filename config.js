// TOJAYD Stays: site settings (v3, 4 Dec 2026). Edit here, or use ./set-config.sh. Empty values keep that feature hidden.
window.TOJAYD_CONFIG = {
  // WhatsApp booking number, international digits only (no +, spaces or leading 0).
  WHATSAPP: "2347070069822",

  // Beds24 booking engine. Leave BEDS24_PROPID empty to hide the live-availability panel.
  // When set (e.g. the Beds24 property ID once the booking page is tested), the panel appears under the price
  // and opens on the chosen stay and dates. Room IDs are optional; they pre-select the stay.
  BEDS24_PROPID: "",
  BEDS24_ROOMIDS: { entire: "", three: "", two: "", master: "" },

  // Airbnb listing URLs, one per stay. Empty = hidden.
  AIRBNB: { entire: "https://www.airbnb.co.uk/rooms/1834225631207003331", three: "", two: "", master: "" },
  // Booking.com property URL. Empty = hidden.
  BOOKING_COM: "",

  CHECKIN: "2pm",
  CHECKOUT: "11am",
  INSTAGRAM: "tojaydlagos"
};
