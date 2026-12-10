// jsdom logs "Not implemented" for the real scrollTo. The app calls it on
// navigation and when a dialog closes. A quiet stub keeps that noise out of tests.
window.scrollTo = () => {};
