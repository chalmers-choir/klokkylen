# Domain

Klokkylen answers three questions: what can members take from the fridge, what does the club have in stock, and what is it worth?

- **Products** are in the catalogue. A product is either a drink sold by the can or bottle, or liquor, which is tracked bottle by bottle.
- **Records** say what happened: a purchase, a stock count, waste, representation, a bottle opened or emptied, or a new price. A saved record is never edited. A mistake is voided and entered again.
- **Stock movements** are how records change stock. Together they form the stock ledger, and everything else is read from it: the fridge, expected stock, values and history.
- **Members** see drinks and whether they're available, like them, report one as empty and wish for new ones. **Admins** do the rest.

Sales aren't recorded yet. What's missing at a stock count is reported as unrecorded sales.

Read on:

- [Inventory](inventory.md): how stock changes, with examples and the rules that must hold.
- [Valuation](valuation.md): purchase cost, selling prices and estimated profit.
- [Glossary](glossary.md): every term, in English and Swedish.

## Product photos

In **Produktkatalog**, choose a JPEG, PNG or WebP file, or paste an HTTPS image link or product page. **Förhandsvisa** lets you check the picture first. Saving the product always stores a private copy of a new image, including one suggested by Open Food Facts. If a shop page has no usable preview, try a direct image link or upload a file.

A product has one picture. **Ta bort bild** clears it when you save. A failed replacement leaves the saved picture alone. Deactivating a product keeps its picture. Older links continue to work until [copied to Garage](../operations.md#copy-existing-product-photos).

## What members see

The fridge shows active drinks, and inactive ones until they run out. Liquor is only shown to admins.

| Expected stock | Label       |
| -------------- | ----------- |
| 4 or more      | **I lager** |
| 1 to 3         | **Få kvar** |
| 0 or less      | **Slut**    |

Each drink stands on its own shelf: **Öl**, **Cider**, **Alkoholfritt** (at most 0.5% alcohol) or **Övrigt**. Shelves only group drinks; stock is one number for all of Klok. Drinks that have run out come last.

A member who finds a drink gone reports **Inga kvar**. It shows as **Slut** at once, and an admin confirms zero or enters how many are left. Either answer saves a partial stock count of that drink. A purchase of the drink, or a count made after the report, also settles it. There can be one waiting report per drink.
