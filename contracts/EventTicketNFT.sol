// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// @title EventTicketNFT - Sistem Tiket Event Anti-Calo Berbasis NFT
/// @notice Mengelola pembuatan event berbayar, minting tiket primer dengan batas per wallet,
///         pasar jual ulang resmi (Fair Resale) dengan batas harga & royalti otomatis,
///         serta verifikasi check-in permanen oleh Gatekeeper.
contract EventTicketNFT {
    enum ActionType {
        MINT,
        RESALE,
        CHECKIN
    }

    struct EventData {
        uint256 id;
        string name;
        address organizer;
        uint256 price;
        uint256 maxSupply;
        uint256 mintedCount;
        uint256 maxPerWallet;
        uint256 maxResalePrice;
        uint256 royaltyBps;
        bool isActive;
    }

    struct Ticket {
        uint256 tokenId;
        uint256 eventId;
        address owner;
        bool isUsed;
        uint256 mintedAt;
    }

    struct Listing {
        bool isListed;
        uint256 price;
        address seller;
    }

    struct HistoryRecord {
        ActionType action;
        address from;
        address to;
        uint256 price;
        uint256 timestamp;
    }

    uint256 public nextEventId = 1;
    uint256 public nextTokenId = 1;
    bool private locked;

    mapping(uint256 => EventData) public events;
    mapping(uint256 => Ticket) public tickets;
    mapping(uint256 => Listing) public listings;
    mapping(uint256 => mapping(address => uint256)) public boughtCount;
    mapping(uint256 => mapping(address => uint256)) public activeOwnedCount;
    mapping(uint256 => mapping(address => bool)) public isGatekeeper;
    mapping(uint256 => HistoryRecord[]) private ticketHistory;
    mapping(address => uint256) public pendingWithdrawals;

    event EventCreated(
        uint256 indexed eventId,
        address indexed organizer,
        string name,
        uint256 price,
        uint256 maxSupply,
        uint256 maxPerWallet,
        uint256 maxResalePrice,
        uint256 royaltyBps
    );
    event EventStatusToggled(uint256 indexed eventId, bool isActive);
    event GatekeeperUpdated(uint256 indexed eventId, address indexed gatekeeper, bool status);
    event TicketMinted(uint256 indexed tokenId, uint256 indexed eventId, address indexed buyer, uint256 price);
    event TicketListed(uint256 indexed tokenId, address indexed seller, uint256 price);
    event TicketListingCancelled(uint256 indexed tokenId, address indexed seller);
    event TicketResold(uint256 indexed tokenId, address indexed from, address indexed to, uint256 price, uint256 royalty);
    event TicketCheckedIn(uint256 indexed tokenId, uint256 indexed eventId, address indexed owner, address gatekeeper);
    event FundsWithdrawn(address indexed organizer, uint256 amount);

    modifier nonReentrant() {
        require(!locked, "Reentrancy terdeteksi");
        locked = true;
        _;
        locked = false;
    }

    modifier eventExists(uint256 eventId) {
        require(eventId > 0 && eventId < nextEventId, "Event tidak ditemukan");
        _;
    }

    modifier ticketExists(uint256 tokenId) {
        require(tokenId > 0 && tokenId < nextTokenId, "Tiket tidak ditemukan");
        _;
    }

    modifier onlyOrganizer(uint256 eventId) {
        require(events[eventId].organizer == msg.sender, "Hanya organizer event");
        _;
    }

    // ===== Manajemen Event (Organizer) =====

    function createEvent(
        string calldata name,
        uint256 price,
        uint256 maxSupply,
        uint256 maxPerWallet,
        uint256 maxResalePrice,
        uint256 royaltyBps
    ) external returns (uint256 eventId) {
        require(bytes(name).length > 0 && bytes(name).length <= 100, "Nama event 1-100 karakter");
        require(price > 0, "Harga tiket harus > 0");
        require(maxSupply > 0, "Kuota tiket harus > 0");
        require(maxPerWallet > 0 && maxPerWallet <= maxSupply, "Batas per wallet tidak valid");
        require(maxResalePrice >= price, "Batas resale harus >= harga asli");
        require(royaltyBps <= 1000, "Royalti maksimal 10% (1000 bps)");

        eventId = nextEventId++;
        events[eventId] = EventData({
            id: eventId,
            name: name,
            organizer: msg.sender,
            price: price,
            maxSupply: maxSupply,
            mintedCount: 0,
            maxPerWallet: maxPerWallet,
            maxResalePrice: maxResalePrice,
            royaltyBps: royaltyBps,
            isActive: true
        });

        emit EventCreated(eventId, msg.sender, name, price, maxSupply, maxPerWallet, maxResalePrice, royaltyBps);
    }

    function toggleEventStatus(uint256 eventId) external eventExists(eventId) onlyOrganizer(eventId) {
        EventData storage ev = events[eventId];
        ev.isActive = !ev.isActive;
        emit EventStatusToggled(eventId, ev.isActive);
    }

    function setGatekeeper(
        uint256 eventId,
        address gatekeeper,
        bool status
    ) external eventExists(eventId) onlyOrganizer(eventId) {
        require(gatekeeper != address(0), "Alamat gatekeeper tidak valid");
        isGatekeeper[eventId][gatekeeper] = status;
        emit GatekeeperUpdated(eventId, gatekeeper, status);
    }

    // ===== Pembelian Primer (Minting) =====

    function buyTicket(uint256 eventId) external payable eventExists(eventId) nonReentrant returns (uint256 tokenId) {
        EventData storage ev = events[eventId];
        require(ev.isActive, "Penjualan event sedang ditutup");
        require(ev.mintedCount < ev.maxSupply, "Kuota tiket sudah habis");
        require(boughtCount[eventId][msg.sender] < ev.maxPerWallet, "Melebihi batas beli primer per wallet");
        require(activeOwnedCount[eventId][msg.sender] < ev.maxPerWallet, "Melebihi batas kepemilikan aktif per wallet");
        require(msg.value == ev.price, "Nominal pembayaran harus sesuai harga tiket");

        ev.mintedCount += 1;
        boughtCount[eventId][msg.sender] += 1;
        activeOwnedCount[eventId][msg.sender] += 1;
        pendingWithdrawals[ev.organizer] += msg.value;

        tokenId = nextTokenId++;
        tickets[tokenId] = Ticket({
            tokenId: tokenId,
            eventId: eventId,
            owner: msg.sender,
            isUsed: false,
            mintedAt: block.timestamp
        });

        ticketHistory[tokenId].push(
            HistoryRecord({
                action: ActionType.MINT,
                from: address(0),
                to: msg.sender,
                price: msg.value,
                timestamp: block.timestamp
            })
        );

        emit TicketMinted(tokenId, eventId, msg.sender, msg.value);
    }

    // ===== Fair Resale (Pasar Sekunder Anti-Calo) =====

    function listForResale(uint256 tokenId, uint256 resalePrice) external ticketExists(tokenId) {
        Ticket storage t = tickets[tokenId];
        Listing storage l = listings[tokenId];
        EventData storage ev = events[t.eventId];

        require(t.owner == msg.sender, "Bukan pemilik tiket");
        require(!t.isUsed, "Tiket sudah dipakai check-in");
        require(!l.isListed, "Tiket sudah terdaftar di resale");
        require(resalePrice > 0, "Harga resale harus > 0");
        require(resalePrice <= ev.maxResalePrice, "Harga melebihi batas anti-calo");

        listings[tokenId] = Listing({
            isListed: true,
            price: resalePrice,
            seller: msg.sender
        });

        emit TicketListed(tokenId, msg.sender, resalePrice);
    }

    function cancelResale(uint256 tokenId) external ticketExists(tokenId) {
        Listing storage l = listings[tokenId];
        require(l.isListed, "Tiket tidak sedang dijual ulang");
        require(l.seller == msg.sender && tickets[tokenId].owner == msg.sender, "Bukan penjual tiket");

        delete listings[tokenId];
        emit TicketListingCancelled(tokenId, msg.sender);
    }

    function buyResaleTicket(uint256 tokenId) external payable ticketExists(tokenId) nonReentrant {
        Ticket storage t = tickets[tokenId];
        Listing memory l = listings[tokenId];
        EventData storage ev = events[t.eventId];

        require(l.isListed, "Tiket tidak tersedia untuk resale");
        require(msg.sender != l.seller, "Tidak boleh membeli tiket milik sendiri");
        require(!t.isUsed, "Tiket sudah dipakai check-in");
        require(activeOwnedCount[t.eventId][msg.sender] < ev.maxPerWallet, "Melebihi batas kepemilikan per wallet");
        require(msg.value == l.price, "Nominal pembayaran harus sesuai harga resale");

        uint256 royalty = (l.price * ev.royaltyBps) / 10000;
        uint256 sellerProceeds = l.price - royalty;

        // Effects sebelum interaction (CEI)
        pendingWithdrawals[ev.organizer] += royalty;
        activeOwnedCount[t.eventId][l.seller] -= 1;
        activeOwnedCount[t.eventId][msg.sender] += 1;
        t.owner = msg.sender;
        delete listings[tokenId];

        ticketHistory[tokenId].push(
            HistoryRecord({
                action: ActionType.RESALE,
                from: l.seller,
                to: msg.sender,
                price: l.price,
                timestamp: block.timestamp
            })
        );

        emit TicketResold(tokenId, l.seller, msg.sender, l.price, royalty);

        (bool sent, ) = payable(l.seller).call{value: sellerProceeds}("");
        require(sent, "Transfer dana ke penjual gagal");
    }

    // ===== Verifikasi & Check-In Gatekeeper =====

    function checkInTicket(uint256 tokenId, address claimedOwner) external ticketExists(tokenId) {
        Ticket storage t = tickets[tokenId];
        EventData storage ev = events[t.eventId];

        require(
            isGatekeeper[t.eventId][msg.sender] || msg.sender == ev.organizer,
            "Hanya gatekeeper atau organizer"
        );
        require(t.owner == claimedOwner, "Pemilik tiket tidak sesuai");
        require(!t.isUsed, "Tiket sudah pernah check-in");
        require(!listings[tokenId].isListed, "Tiket sedang di-list untuk resale");

        t.isUsed = true;

        ticketHistory[tokenId].push(
            HistoryRecord({
                action: ActionType.CHECKIN,
                from: claimedOwner,
                to: msg.sender,
                price: 0,
                timestamp: block.timestamp
            })
        );

        emit TicketCheckedIn(tokenId, t.eventId, claimedOwner, msg.sender);
    }

    // ===== Penarikan Dana Organizer (Pull-Payment) =====

    function withdraw() external nonReentrant {
        uint256 amount = pendingWithdrawals[msg.sender];
        require(amount > 0, "Tidak ada saldo untuk ditarik");

        pendingWithdrawals[msg.sender] = 0;

        (bool sent, ) = payable(msg.sender).call{value: amount}("");
        require(sent, "Penarikan dana gagal");

        emit FundsWithdrawn(msg.sender, amount);
    }

    // ===== View Functions (Read-Only) =====

    function getAllEvents() external view returns (EventData[] memory list) {
        uint256 total = nextEventId - 1;
        list = new EventData[](total);
        for (uint256 i = 0; i < total; i++) {
            list[i] = events[i + 1];
        }
    }

    function getTicketsByOwner(address owner) external view returns (Ticket[] memory owned) {
        uint256 total = nextTokenId - 1;
        uint256 count = 0;
        for (uint256 i = 1; i <= total; i++) {
            if (tickets[i].owner == owner) {
                count++;
            }
        }
        owned = new Ticket[](count);
        uint256 idx = 0;
        for (uint256 i = 1; i <= total; i++) {
            if (tickets[i].owner == owner) {
                owned[idx++] = tickets[i];
            }
        }
    }

    function getAllResaleListings()
        external
        view
        returns (Ticket[] memory listedTickets, Listing[] memory listingDetails)
    {
        uint256 total = nextTokenId - 1;
        uint256 count = 0;
        for (uint256 i = 1; i <= total; i++) {
            if (listings[i].isListed) {
                count++;
            }
        }
        listedTickets = new Ticket[](count);
        listingDetails = new Listing[](count);
        uint256 idx = 0;
        for (uint256 i = 1; i <= total; i++) {
            if (listings[i].isListed) {
                listedTickets[idx] = tickets[i];
                listingDetails[idx] = listings[i];
                idx++;
            }
        }
    }

    function getTicketHistory(uint256 tokenId) external view ticketExists(tokenId) returns (HistoryRecord[] memory) {
        return ticketHistory[tokenId];
    }

    function verifyTicket(uint256 tokenId, address claimedOwner)
        external
        view
        returns (bool valid, uint256 eventId, address currentOwner, bool isUsed, bool isListed)
    {
        if (tokenId == 0 || tokenId >= nextTokenId) {
            return (false, 0, address(0), false, false);
        }
        Ticket storage t = tickets[tokenId];
        bool listed = listings[tokenId].isListed;
        bool isValid = (t.owner == claimedOwner) && !t.isUsed && !listed;
        return (isValid, t.eventId, t.owner, t.isUsed, listed);
    }
}
