// Tojayd Stays: site settings (v4, 5 Dec 2026). Edit here, or run ./set-config.sh KEY VALUE. Empty values keep that feature hidden.
window.TOJAYD_CONFIG = {
  // WhatsApp booking number, international digits only. The only business number: +234 707 006 9822.
  WHATSAPP: "2347070069822",

  // Beds24 booking engine. Empty = hidden. When set, a live-availability panel appears on /book/.
  BEDS24_PROPID: "",
  BEDS24_ROOMIDS: { entire: "", three: "", two: "", master: "" },

  // Airbnb listing URLs, one per stay. Empty = hidden. Only the entire home is live on Airbnb (checked 5 Dec 2026).
  AIRBNB: { entire: "https://www.airbnb.co.uk/rooms/1834225631207003331", three: "", two: "", master: "" },
  // Booking.com property URL (entire home only). Empty = hidden.
  BOOKING_COM: "",

  // Guest reviews. Empty = the reviews block stays hidden. Real reviews only, copied word for word, with the guest's permission.
  // Example: { quote: "…", name: "Adaeze", stay: "Entire home", date: "January 2027", source: "Airbnb" }
  REVIEWS: [],

  // Visitor statistics. No keys are shipped. Plausible is cookieless (no banner). GA4 sets cookies, so the site asks for consent first.
  // If you switch either on, update the Privacy section on /policies/ to name the service.
  ANALYTICS: { PLAUSIBLE_DOMAIN: "", GA4_ID: "" }
};
