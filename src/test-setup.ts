import "@testing-library/jest-dom/vitest";

// jsdom no implementa el desplazamiento.
if (!Element.prototype.scrollTo) Element.prototype.scrollTo = () => {};
