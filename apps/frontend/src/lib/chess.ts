import { Chess } from "chess.js";

interface MoveLike{
    san?: string | null;
    from: string;
    to: string;
    promotion?: string | null;
}

//Play a move that come from server.. SAN is available use that else fallback to from/to
export function applyMove(chess: Chess, m: MoveLike){
    if(m.san){
        try{
            return chess.move(m.san);
        }
        catch{
            //Fallback through to from/to
        }
    }
    return chess.move({from: m.from, to: m.to, promotion: m.promotion?? 'q'});
}